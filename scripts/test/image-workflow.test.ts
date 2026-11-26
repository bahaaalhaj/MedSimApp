import assert from 'node:assert/strict';
import test from 'node:test';
import { CLINICAL_CASE_BY_ID, HISTORICAL_CLINICAL_CASE_VERSIONS, toSafeEncounterCase } from '../../src/clinical/cases.ts';
import { buildImageMappings, buildImageReleasePayload, buildImageReviewSheets } from '../clinical/image-review-model.ts';
import { buildLearnerCaseSemanticPayload } from '../clinical/generated-artifacts.ts';
import { imageAssistanceSummary } from '../../src/agents/evaluationSchema.ts';
import { revealImageExplanation, validateAttemptOrder } from '../../src/clinical/investigationApi.ts';
import { buildExportModel } from '../clinical/export-review-model.ts';
import images from '../../src/clinical/image-assets.json' with { type: 'json' };
import { sessionPercentage, type TrainingHistoryEntry } from '../../src/profile/trainingStats.ts';

test('all 56 handoff images and 77 mappings retain separate release and source provenance', () => {
  assert.equal(images.assets.length, 56);
  assert.equal(images.mappings.length, 77);
  assert.equal(images.assets.filter((item) => item.handoff_owner_release_approval).length, 1);
  assert.equal(images.assets.every((item) => item.owner_release_approval), true);
  assert.equal(images.assets.every((item) => item.technicalCheck.decode === 'PNG-decoded'), true);
  const released = buildImageReleasePayload().mappings;
  assert.equal(released.length, 52);
  assert.equal(new Set(released.map((row) => row.sha256)).size, 47);
  assert.equal(released.every((row) => row.clinicalRelease === 'owner-confirmed-clinical-review-approved'), true);
  const rows = buildImageMappings();
  assert.equal(rows.filter((row) => row.report_state === 'existing-formative-report' && row.asset_id).length, 52);
  assert.equal(rows.filter((row) => !row.asset_id).length, 16);
  assert.equal(buildImageReviewSheets().Image_Case_Coverage.length, 72);
});

test('owner confirmation records the supplied reviewer without invented professional credentials or content approval', () => {
  assert.equal(images.imageReview.reviewerName, 'الدكتور محمد الأحمد');
  assert.equal(images.imageReview.reviewedAt, '2026-11-26');
  assert.equal(images.imageReview.reviewerIdentifierType, 'generated-internal-identifier-not-professional-registration');
  for (const field of ['reviewerSpecialty', 'licenceNumber', 'reviewerCredentials', 'directSignedDocumentation'] as const) assert.equal(images.imageReview[field], null);
  assert.equal(images.imageReview.independentlyVerified, false);
  assert.equal(images.assets.every((row) => row.review_status === 'owner-confirmed-clinical-review-approved' && row.clinical_release_decision === 'approved'), true);
  const rows = buildImageMappings();
  assert.equal(rows.some((row) => row.report_changed_since_handoff), false);
  assert.equal(rows.filter((row) => row.asset_id && row.reviewed_report_sha256 === row.current_report_sha256).length, 52);
  const drafts = rows.filter((row) => row.report_state === 'inactive-draft-report');
  assert.equal(drafts.length, 9);
  assert.equal(drafts.every((row) => row.release_state === 'approved-image-inactive-content-pending' && row.inactive_reason?.includes('separate clinical-content approval')), true);
  assert.equal(images.assets.filter((row) => !row.runtime_eligible).length, 9);
  assert.equal(images.mappings.filter((row) => 'imageReviewApproval' in row).length, 61);
  const model = buildExportModel({ generatedAt: 'fixture', gitCommit: 'fixture', workingTreeStatus: 'fixture' });
  assert.equal(model.sheets.Investigations.filter((row) => row.imaging_present).length, 52);
  assert.equal(model.sheets.Image_Provenance.filter((row) => row.synthetic).length, 52);
});

test('release rejects changed reports, versions, images and inconsistent approval evidence', () => {
  const mapping = images.mappings.find((row) => 'releaseApproval' in row)!;
  const approval = (mapping as unknown as { releaseApproval: Record<string, string> }).releaseApproval;
  for (const [field, invalid] of [['caseVersion', 'old'], ['investigationId', 'wrong'], ['reportSha256', 'changed'], ['imageSha256', 'changed'], ['reviewerId', 'unbound-reviewer'], ['evidence', 'unverified-replacement']]) {
    const before = approval[field];
    try {
      approval[field] = invalid;
      assert.throws(() => buildImageReleasePayload(), /does not match|provenance/);
    } finally { approval[field] = before; }
  }
  const report = mapping.report;
  try {
    mapping.report = `${report} Revised clinical interpretation.`;
    assert.throws(() => buildImageReleasePayload(), /Changed handoff report/);
  } finally { mapping.report = report; }
  assert.equal(buildImageReleasePayload().mappings.length, 52);
});

test('distinct canonical assay/anatomical IDs retain old definitions and aliases', () => {
  for (const [caseId, previousId, newId] of [['card-003','bnp','nt-probnp'], ['uro-006','us-pelvis','us-scrotum-doppler'], ['rheum-005','mri-lspine','mri-inflammatory-back-pain']]) {
    const current = CLINICAL_CASE_BY_ID.get(caseId)!;
    const updated = current.investigations.find((item) => item.testId === newId)!;
    assert.deepEqual(updated.aliases, [previousId]);
    assert.equal(current.caseVersion, '1.3.0');
    assert.ok(HISTORICAL_CLINICAL_CASE_VERSIONS.some((item) => item.caseId === caseId && item.caseVersion !== current.caseVersion && item.investigations.some((old) => old.testId === previousId)));
  }
});

test('retained learner versions use their own clinical options and variant policy', () => {
  const history = buildLearnerCaseSemanticPayload().historicalCases;
  for (const row of history) {
    const original = HISTORICAL_CLINICAL_CASE_VERSIONS.find((item) => item.caseId === row.caseId && item.caseVersion === row.caseVersion)!;
    assert.deepEqual(row.diagnosisOptions, original.differentialDiagnoses.map(({ diagnosisId, label }) => ({ diagnosisId, label })));
    assert.deepEqual(row.variantPolicy, original.variantPolicy);
  }
});

test('clinical corrections preserve values, conditional selection and limits', () => {
  const get = (caseId: string, id: string) => CLINICAL_CASE_BY_ID.get(caseId)!.investigations.find((item) => item.testId === id)!;
  for (const [caseId, id] of [['ent-004','ct-head'], ['oph-001','cbc'], ['allergy-001','cbc'], ['ent-010','mri-brain']]) assert.equal(get(caseId, id).role, 'conditional');
  assert.match(get('peds-002','peak-flow').result, /60%.*acute-severe/s);
  assert.match(get('card-003','troponin').result, /12 ng\/L.*cannot be established/s);
  assert.match(get('endo-004','us-pelvis').result, /does not establish contemporary/);
  for (const current of CLINICAL_CASE_BY_ID.values()) for (const row of current.investigations) if (!row.abnormal) assert.deepEqual(row.arguesAgainstDiagnosisIds, []);
  assert.match(CLINICAL_CASE_BY_ID.get('obgyn-002')!.managementPlan.summary, /direct emergency assessment/);
  assert.match(CLINICAL_CASE_BY_ID.get('ent-010')!.managementPlan.summary, /within 24 hours/);
  for (const [caseId, diagnosis] of [['ent-004', 'BPPV'], ['oph-001', 'glaucoma'], ['allergy-001', 'allergic rhinitis']]) {
    const safe = toSafeEncounterCase(CLINICAL_CASE_BY_ID.get(caseId)!).investigations;
    assert.equal(safe.some((row) => `${row.reason} ${row.prerequisite}`.includes(diagnosis)), false);
  }
});

test('assistance contract verifies count, cap, floor, uniqueness and accepted receipts', () => {
  for (const [count, deduction] of [[0,0],[1,.5],[2,1],[6,3],[10,3]]) {
    const events = Array.from({ length: count }, (_, i) => ({ schemaVersion: '1.0.0', policy: 'image-explanation-assistance-v1', requestId: `fixture-request-${i}`, caseId: 'fixture', caseVersion: '1.3.0', investigationId: `${i}`, requestedAt: 1, acceptedAt: 2, chargeable: true, deliveryState: 'accepted' }));
    const summary = { policy: 'image-explanation-assistance-v1', base_score: 2, explanation_count: count, deduction, final_score: Math.max(0,2-deduction), maximum: 85, events };
    assert.equal(imageAssistanceSummary.safeParse(summary).success, true);
    assert.equal(imageAssistanceSummary.safeParse({ ...summary, deduction: deduction + .5 }).success, false);
    if (count) assert.equal(imageAssistanceSummary.safeParse({ ...summary, events: events.map((event) => ({ ...event, deliveryState: 'pending' })) }).success, false);
  }
});

test('receipt failure does not deliver explanation to the UI; manual replay keeps the request ID', async () => {
  const original = globalThis.fetch;
  const calls: Array<{ url: string; body: Record<string, unknown> }> = [];
  let fail = true;
  globalThis.fetch = async (url, options) => {
    calls.push({ url: String(url), body: JSON.parse(String(options?.body)) });
    if (String(url).endsWith('/explanation')) return Response.json({ requestId: 'same-request-0001', explanation: 'Protected authored explanation', learningOnly: false });
    if (fail) return Response.json({ detail: 'Receipt temporarily unavailable' }, { status: 503 });
    return Response.json({ orderId: 'order', investigationId: 'cxr', orderedAt: 0, availableAt: 0, status: 'available', indication: '', resultSnapshot: { investigationId: 'cxr', name: 'Chest radiograph', category: 'imaging', resultText: 'Protected authored explanation', abnormal: true, verificationStatus: 'unresolved', scoreable: false } });
  };
  try {
    await assert.rejects(revealImageExplanation('attempt','order','same-request-0001'));
    fail = false;
    const result = await revealImageExplanation('attempt','order','same-request-0001');
    assert.equal(result.order?.resultSnapshot?.resultText, 'Protected authored explanation');
    assert.equal(calls.every((call) => call.body.requestId === 'same-request-0001'), true);
  } finally { globalThis.fetch = original; }
});

test('redacted image orders validate without transmitting interpretation or abnormality', () => {
  const row = validateAttemptOrder({ orderId: 'order', investigationId: 'cxr', orderedAt: 1, availableAt: 2, status: 'available', indication: '', image: { state: 'released', deliveryToken: 'opaque-token-12345678901234', explanationRevealed: false, disclosure: 'Synthetic illustration' }, resultSnapshot: { investigationId: 'cxr', name: 'Chest radiograph', category: 'imaging', resultText: '', abnormal: null, verificationStatus: 'unresolved', scoreable: false } }, 'cxr', 'order', true);
  assert.equal(row.resultSnapshot?.structuredResult, undefined);
  assert.equal(row.resultSnapshot?.resultText, '');
});

test('saved history uses the frozen final score while older entries and domain weights retain their rules', () => {
  const previous: TrainingHistoryEntry = { savedAt: 1, caseId: 'fixture', evaluation: { domain_scores: {
    data_gathering: { raw: 25, max: 50 }, clinical_management: { raw: 15, max: 35 }, interpersonal: { raw: 0, max: 0 },
  } } };
  const original = JSON.stringify(previous);
  assert.equal(sessionPercentage(previous), 40 / 85);
  const adjusted: TrainingHistoryEntry = { ...previous, evaluation: { ...previous.evaluation,
    image_assistance: { policy: 'image-explanation-assistance-v1', final_score: 37, maximum: 85 } } };
  assert.equal(sessionPercentage(adjusted), 37 / 85);
  assert.equal(JSON.stringify(previous), original);
});

test('review exports include all 900 runtime history rows, explicit units and separate effective weights', () => {
  const model = buildExportModel({ generatedAt: 'fixture', gitCommit: 'fixture', workingTreeStatus: 'fixture' });
  const current = model.sheets.History_Questions.filter((row) => String(row.export_case_key).startsWith('canonical:'));
  assert.equal(current.length, 900);
  assert.equal(current.filter((row) => row.predefined === false).length, 465);
  assert.equal(model.sheets.Review_Records.some((row) => row.review_evidence_present === true), false);
  assert.equal(model.sheets.Investigations.filter((row) => row.result_is_unavailable).every((row) => row.result_is_case_specific === false), true);
  for (const row of model.sheets.Vital_Signs.filter((row) => String(row.export_case_key).startsWith('canonical:'))) {
    assert.equal(row.heart_rate_unit, 'beats/min');
    assert.equal(row.blood_pressure_unit, 'mmHg');
    assert.equal(row.respiratory_rate_unit, 'breaths/min');
    assert.equal(row.spo2_unit, '%');
    assert.equal(row.temperature_unit, '\u00b0C');
  }
  const rubric = model.sheets.Rubric_Criteria.filter((row) => row.case_id === 'im-005' && row.case_version === '1.3.0');
  assert.equal(rubric.reduce((sum,row) => sum + Number(row.weight),0), 100);
  assert.equal(rubric.reduce((sum,row) => sum + Number(row.current_effective_weight),0), 85);
});
