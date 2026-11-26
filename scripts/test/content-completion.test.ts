import assert from 'node:assert/strict';
import test from 'node:test';
import { CLINICAL_CASES, PRE_REVIEW_CASES, CONTENT_BASE_CASES, HISTORICAL_CLINICAL_CASE_VERSIONS, getServerPatientSource } from '../../src/clinical/cases.ts';
import { CONTENT_REVISIONS, contentVersionFor } from '../../src/clinical/content-revisions.ts';
import { CLINICAL_REFERENCE_BY_ID } from '../../src/clinical/references.ts';
import { validInvestigationResult } from '../../src/clinical/investigationResultValidation.ts';
import { buildLocalAiSemanticPayload, buildLearnerCaseSemanticPayload, buildInvestigationSemanticPayload } from '../clinical/generated-artifacts.ts';
import { buildContentReviewRows } from '../clinical/content-review-model.ts';
import { getPatientCaseVersion } from '../../src/data/cases.ts';
import sources from '../../src/clinical/content-sources.json' with { type: 'json' };

test('every material revision retains its old definition and changes only the registered fields', () => {
  const changed = PRE_REVIEW_CASES.filter((item) => item.caseVersion !== '1.1.0');
  assert.equal(changed.length, 25);
  for (const current of PRE_REVIEW_CASES) {
    const previous = CONTENT_BASE_CASES.find((item) => item.caseId === current.caseId)!;
    const { caseVersion: _version, dialogueHistory: _history, dialogueHistoryScopes: _scopes,
      investigations: _investigations, references: _refs, evidenceMappings: _mappings,
      referenceSetVersion: _refVersion, changeSummary: _summary, ...unchanged } = current;
    const { caseVersion: _oldVersion, investigations: _oldInvestigations, references: _oldRefs,
      evidenceMappings: _oldMappings, referenceSetVersion: _oldRefVersion, changeSummary: _oldSummary, ...baseline } = previous;
    assert.deepEqual(unchanged, baseline, current.caseId);
    for (const investigation of current.investigations) {
      const old = previous.investigations.find((row) => row.testId === investigation.testId)!;
      const override = CONTENT_REVISIONS.investigationSelectionOverrides.find((row) => row.caseId === current.caseId && row.testId === investigation.testId);
      assert.deepEqual(investigation, override ? { ...old, role: 'conditional', availability: 'conditional', classification: 'useful',
        reason: override.reason, prerequisite: override.prerequisite, referenceIds: [...old.referenceIds, override.referenceId] } : old);
    }
    if (current !== previous) assert.ok(HISTORICAL_CLINICAL_CASE_VERSIONS.includes(previous));
  }
});

test('all scopes and focused facts resolve to their own original case source', () => {
  for (const row of CONTENT_REVISIONS.historyScopes) {
    assert.ok(getServerPatientSource(row.caseId)!.anamnesis.some((item) => item.id === row.sourceQuestionId));
    assert.equal(row.requiresSubject, true);
  }
  const runtime = buildLocalAiSemanticPayload();
  for (const row of CONTENT_REVISIONS.history) {
    const matches = runtime.cases.filter((item) => item.patient.history.some((fact) => fact.id === row.id));
    assert.deepEqual(matches.map((item) => item.caseId), [row.caseId]);
    const fact = matches[0].patient.history.find((item) => item.id === row.id)!;
    assert.equal(fact.answer, row.answer);
    assert.equal(fact.relevant, false);
  }
});

test('72 case reviews, 407 history drafts and 30 results remain gated with exact source sections', () => {
  for (const source of sources) {
    assert.match(source.url, /^https:\/\//, source.referenceId);
    assert.ok(source.title.trim(), source.referenceId);
    assert.notEqual(source.title, source.referenceId.replace(/^CF-/, ''), source.referenceId);
    assert.ok(source.section && source.notes && source.version, source.referenceId);
    assert.equal(source.accessedAt, '2026-11-26');
    assert.notEqual(source.verificationStatus, 'clinician-verified');
  }
  const cases = CONTENT_REVISIONS.draftCases;
  assert.deepEqual(new Set(cases.map((item) => item.caseId)), new Set(CLINICAL_CASES.map((item) => item.caseId)));
  assert.equal(cases.flatMap((item) => item.history).length, 407);
  assert.equal(cases.flatMap((item) => item.investigationDrafts).length, 30);
  const runtime = JSON.stringify([buildLocalAiSemanticPayload(), buildInvestigationSemanticPayload(), buildLearnerCaseSemanticPayload()]);
  for (const draft of cases) {
    assert.equal(draft.baseCaseVersion, contentVersionFor(draft.caseId));
    assert.equal(draft.runtimeEligibility, 'blocked-pending-qualified-review');
    assert.equal(draft.reviewerId, null);
    assert.equal(draft.reviewerName, null);
    assert.equal(draft.reviewedAt, null);
    assert.ok(draft.pathwayReview.qualifiedReviewAction.length > 25);
    assert.ok(draft.pathwayReview.sourceSection.length > 3);
    for (const id of draft.pathwayReview.referenceIds) assert.ok(CLINICAL_REFERENCE_BY_ID.has(id), id);
    for (const history of draft.history) {
      assert.equal(history.provenance, 'synthetic-scenario-detail');
      assert.deepEqual(history.referenceIds, []);
      assert.equal(history.scoreable, false);
      assert.equal(runtime.includes(JSON.stringify(history)), false);
    }
    for (const investigation of draft.investigationDrafts) {
      assert.ok(validInvestigationResult(investigation.structuredResult));
      assert.ok(investigation.sourceSection);
      assert.ok(investigation.clinicalPurpose);
      assert.equal(investigation.scoreable, false);
      assert.deepEqual(investigation.rubricCriterionIds, []);
      for (const id of investigation.referenceIds) assert.ok(CLINICAL_REFERENCE_BY_ID.has(id), id);
      assert.equal(runtime.includes(JSON.stringify(investigation.structuredResult)), false);
    }
  }
  const rows = buildContentReviewRows();
  assert.equal(rows.changes.length, 464);
  assert.equal(rows.queue.length, 72);
  assert.equal(rows.sourceMap.length, 33);
});

test('current and old learner versions expose neither draft values nor hidden truth', () => {
  const safe = buildLearnerCaseSemanticPayload();
  assert.equal(safe.historicalCases.length, 100);
  for (const current of safe.cases) {
    const old = getPatientCaseVersion(current.caseId, '1.1.0');
    assert.ok(old);
    assert.equal(getPatientCaseVersion(current.caseId, 'unavailable'), undefined);
  }
  const serialized = JSON.stringify(safe);
  for (const key of ['answer', 'structuredResult', 'correctDiagnosisId', 'rubric', 'draftHistory', 'reviewerId'])
    assert.equal(serialized.includes(`"${key}":`), false, key);
  for (const draft of CONTENT_REVISIONS.draftCases) for (const row of draft.history)
    assert.equal(serialized.includes(row.answer), false);
});

test('new fictional context preserves explicit existing occupation and relationship anchors', () => {
  for (const [caseId, sourcePattern, domain, draftPattern] of [
    ['derm-008', /construction worker/i, 'occupation', /construction/i],
    ['onc-001', /shipyards in my 20s/i, 'occupation', /shipyards in my twenties/i],
    ['id-001', /worked in shelter/i, 'occupation', /homeless shelter/i],
    ['psych-010', /marriage/i, 'marital-status', /married.*strained/i],
    ['pulm-003', /wife complains/i, 'living-circumstances', /my wife/i],
  ] as const) {
    const original = getServerPatientSource(caseId)!;
    assert.ok(original.anamnesis.some((row) => sourcePattern.test(row.answer)), caseId);
    const draft = CONTENT_REVISIONS.draftCases.find((row) => row.caseId === caseId)!;
    const fact = draft.history.find((row) => row.domain === domain)!;
    assert.match(fact.answer, draftPattern);
    assert.equal(fact.provenance, 'synthetic-scenario-detail', 'Consistency is not extraction or clinical approval');
  }
  for (const caseId of ['peds-001', 'peds-002', 'peds-005', 'derm-003', 'ent-003']) {
    const fact = CONTENT_REVISIONS.draftCases.find((row) => row.caseId === caseId)!.history.find((row) => row.domain === 'marital-status')!;
    assert.doesNotMatch(fact.answer, /I am married|I have never been married|not applicable/i);
  }
});
