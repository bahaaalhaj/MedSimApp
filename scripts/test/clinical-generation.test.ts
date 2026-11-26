import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  CLINICAL_CASES,
  CONTENT_BASE_CASES,
  toSafeCaseSummary,
  toSafeEncounterCase,
} from '../../src/clinical/cases.ts';
import {
  CURATED_CASE_IDS_BY_SPECIALTY,
  EXCLUDED_LEGACY_CASE_IDS,
} from '../../src/clinical/curation.ts';
import { CLINICAL_REFERENCE_BY_ID } from '../../src/clinical/references.ts';
import { CASES } from '../../src/data/cases.ts';
import { stableStringify } from '../clinical/export-review-model.ts';
import {
  CANONICAL_CLINICAL_CHECKSUM,
  buildCurationSemanticPayload,
  buildGeneratedTextArtifacts,
  buildInvestigationSemanticPayload,
  buildLearnerCaseSemanticPayload,
  buildLocalAiSemanticPayload,
  buildReferenceCsv,
  buildReferenceMarkdown,
} from '../clinical/generated-artifacts.ts';
import { buildReproducibleReviewModel, reviewArtifactChecksums } from '../clinical/export-review.ts';
import { jsonSemanticSha256, sha256Text } from '../clinical/generation-metadata.ts';

const sha256 = (value: unknown): string => createHash('sha256')
  .update(typeof value === 'string' ? value : stableStringify(value), 'utf8')
  .digest('hex');

const readJson = (path: string): Record<string, any> => JSON.parse(readFileSync(path, 'utf8'));

// Strip only the registered content iteration's additive scope/fact/reference
// metadata to keep the pre-iteration history and approval hashes meaningful.
function preContentProjection(value: ReturnType<typeof buildLocalAiSemanticPayload>): ReturnType<typeof buildLocalAiSemanticPayload> {
  return {
    ...value, references: value.references.filter((reference) => !reference.referenceId.startsWith('CF-')),
    cases: value.cases.map((item) => ({ ...item, caseVersion: '1.1.0',
      evaluation: { ...item.evaluation, allowedReferenceIds: item.evaluation.allowedReferenceIds.filter((id) => !id.startsWith('CF-')) },
      patient: { ...item.patient, history: item.patient.history.filter((row) => !('origin' in row && row.origin === 'existing-authored-fact')).map((row) => {
        const { intentDomains: _domains, subject: _subject, requiresSubject: _required, ...original } = row as typeof row & {
          intentDomains?: string[]; subject?: string; requiresSubject?: boolean };
        return original;
      }) },
    })),
  } as ReturnType<typeof buildLocalAiSemanticPayload>;
}

// Freeze all pre-approval clinical values, while allowing only the explicitly
// authorised supplemental review metadata transition. Original rows are untouched.
function preSupplementalApprovalProjection(value: ReturnType<typeof buildLocalAiSemanticPayload>) {
  value = preContentProjection(value);
  return {
    ...value,
    cases: value.cases.map((item) => ({ ...item, patient: { ...item.patient,
      history: item.patient.history.map((row) => {
        if (!("scoreable" in row && row.scoreable === false)) return row;
        const { clinicianDecision: _decision, reviewerName: _name, reviewerId: _id,
          reviewedAt: _date, reviewEvidence: _evidence, ...clinical } = row;
        return { ...clinical, reviewStatus: 'requires-clinical-review' };
      }),
    } })),
  };
}

function withoutGeneratedMetadata(value: Record<string, any>): Record<string, any> {
  return Object.fromEntries(
    Object.entries(value).filter(([key]) => key !== 'generatedAt' && key !== '_generated'),
  );
}

function preTrustBoundaryLocalAiProjection(value: ReturnType<typeof buildLocalAiSemanticPayload>) {
  value = preContentProjection(value);
  const { references: _references, ...previousTopLevel } = value;
  return {
    ...previousTopLevel,
    cases: value.cases.map((item) => {
      const { postSubmission: _postSubmission, ...legacy } = item;
      return {
        ...legacy,
        patient: {
          ...legacy.patient,
          history: legacy.patient.history.filter((historyItem) => !("scoreable" in historyItem && historyItem.scoreable === false)).map((historyItem) => {
            const { relevant: _relevant, ...previous } = historyItem;
            return previous;
          }),
        },
      };
    }),
  };
}

// The old complete definitions remain frozen for recovery; registered material
// revisions are tested field-by-field in content-completion.test.ts.
test('canonical clinical semantics match the documented investigation-conversion repair snapshot', () => {
  assert.equal(CLINICAL_CASES.length, 72);
  assert.equal(EXCLUDED_LEGACY_CASE_IDS.length, 168);
  assert.equal(CLINICAL_CASES.reduce((count, item) => count + item.investigations.length, 0), 422);
  assert.equal(sha256(CONTENT_BASE_CASES), 'fd51706dd42b85eb38ed3561d01576dac1ed0f931859edec584d8a73b08f5df6');
  assert.equal(sha256(CONTENT_BASE_CASES.map(toSafeCaseSummary)), '3c7ac74c8eea7b8d983417992e9cf8584c7dae117c76bb2dd7b90c7cad766833');
  assert.equal(sha256(CONTENT_BASE_CASES.map(toSafeEncounterCase)), '893782aaf4ba22359d84c32341fad99d0a5195e0c9123ea8e0db01f5e0a9b0b5');
  assert.equal(sha256(CURATED_CASE_IDS_BY_SPECIALTY), '11c9294ac6423444eec2d5b9a91b7a34fc7d5e90376074309d793d8ca293c32b');
  assert.equal(sha256(EXCLUDED_LEGACY_CASE_IDS), '2c83e9b005e47b8c6455c05f8401c83334ced930e189ec55a22fabe9c6b75a4f');
});

test('frontend catalogue is an exact projection of the pre-refactor 72 cases', () => {
  assert.equal(CASES.length, 72);
  assert.equal(sha256(CASES.map((item) => ({ ...item, caseVersion: '1.1.0' }))), 'efab0fc166e662ad556e7ebc15bb86c5956658b397c170f6ad0479931b859d7b');
  assert.deepEqual(new Set(CASES.map((item) => item.id)), new Set(CLINICAL_CASES.map((item) => item.caseId)));
});

test('committed derived payloads retain scoring/history semantics and repaired result conversion', () => {
  const curation = readJson('docs/generated/curation-manifest.json');
  const investigations = readJson('docs/generated/investigation-manifest.server.json');
  const localAi = readJson('docs/generated/local-ai-manifest.server.json');
  const review = readJson('docs/generated/medsim-medical-cases-review.json');
  const reviewClinicalData = {
    cases: review.cases,
    references: review.references,
    reviewRecords: review.reviewRecords,
    legacyMappings: review.legacyMappings,
    issues: review.issues,
    contentReview: review.contentReview,
  };

  assert.equal(sha256(withoutGeneratedMetadata(curation)), 'bbfb6c9c070ac09018334fb494755ce500be6754d4db59ffe88da431eb005fc1');
  assert.equal(sha256(withoutGeneratedMetadata(investigations)), '4785e0133070893caac293641c0e2a2d9a8f277da1fbd305d571fd95b9286a2f');
  assert.equal(sha256(withoutGeneratedMetadata(localAi)), '3db5978e0dc69ef69a6172a414819a75ee1c88f70ee064c88785b096138d7d67');
  assert.equal(sha256(preContentProjection(withoutGeneratedMetadata(localAi) as ReturnType<typeof buildLocalAiSemanticPayload>)), '9857ca3dc6176ba230fcebaaf858602b33fe80f87fbc1c3c74a018f19800577f');
  assert.equal(sha256(preSupplementalApprovalProjection(withoutGeneratedMetadata(localAi) as ReturnType<typeof buildLocalAiSemanticPayload>)), 'e1d4a60e99cc47475d780d89efa865382ff4704100ebad82b31deb0fc0f6d661');
  assert.equal(sha256(preTrustBoundaryLocalAiProjection(withoutGeneratedMetadata(localAi) as ReturnType<typeof buildLocalAiSemanticPayload>)), 'e72f06384ea0fcb26a964d045e3ce9855578d06262306d7794c94a752368be45');
  assert.equal(sha256(reviewClinicalData), 'cc37bcaef0601e10b1f521814349e1393e0f686d055b5409666c0b738374fcef');
  assert.equal(sha256(readFileSync('docs/generated/case-reference-matrix.csv', 'utf8')), '0c5ba534e0bc09b04af0d49a772df0be601d7f537d997e11e8ea063c9e22219d');
  assert.equal(sha256(readFileSync('docs/generated/clinical-references.md', 'utf8')), 'cbffef2a58a8c38ffdd772b147d4a38542c5d89c6eb0c954a74ea2cf4dac285f');
});

test('all generators are stable with documented result conversion and frozen scoring/history', () => {
  assert.deepEqual(buildGeneratedTextArtifacts(), buildGeneratedTextArtifacts());
  assert.equal(CANONICAL_CLINICAL_CHECKSUM, '15e0ff3c4053ad7a6cb3c287e3441736bf9715708f821feb8b602c3afd6af827');
  assert.equal(jsonSemanticSha256(buildCurationSemanticPayload()), 'bbfb6c9c070ac09018334fb494755ce500be6754d4db59ffe88da431eb005fc1');
  assert.equal(jsonSemanticSha256(buildInvestigationSemanticPayload()), '4785e0133070893caac293641c0e2a2d9a8f277da1fbd305d571fd95b9286a2f');
  assert.equal(jsonSemanticSha256(buildLearnerCaseSemanticPayload()), '1b8f1448330de207c1996118a984a3828fd40b1a2ac56b697bb5b86d873e090b');
  assert.equal(jsonSemanticSha256(buildLocalAiSemanticPayload()), '3db5978e0dc69ef69a6172a414819a75ee1c88f70ee064c88785b096138d7d67');
  assert.equal(jsonSemanticSha256(preSupplementalApprovalProjection(buildLocalAiSemanticPayload())), 'e1d4a60e99cc47475d780d89efa865382ff4704100ebad82b31deb0fc0f6d661');
  assert.equal(jsonSemanticSha256(preTrustBoundaryLocalAiProjection(buildLocalAiSemanticPayload())), 'e72f06384ea0fcb26a964d045e3ce9855578d06262306d7794c94a752368be45');
  assert.equal(sha256Text(buildReferenceCsv()), '0c5ba534e0bc09b04af0d49a772df0be601d7f537d997e11e8ea063c9e22219d');
  assert.equal(sha256Text(buildReferenceMarkdown()), 'cbffef2a58a8c38ffdd772b147d4a38542c5d89c6eb0c954a74ea2cf4dac285f');

  const reviewModel = buildReproducibleReviewModel();
  assert.equal(reviewArtifactChecksums(reviewModel).jsonSemanticChecksum, 'cc37bcaef0601e10b1f521814349e1393e0f686d055b5409666c0b738374fcef');
});

test('canonical case/version keys and clinical relationships are unique and resolvable', () => {
  const caseKeys = CLINICAL_CASES.map((item) => `${item.caseId}@${item.caseVersion}`);
  assert.equal(new Set(caseKeys).size, caseKeys.length);

  for (const clinicalCase of CLINICAL_CASES) {
    assert.equal(CURATED_CASE_IDS_BY_SPECIALTY[clinicalCase.specialtyId].includes(clinicalCase.caseId), true);
    for (const referenceId of clinicalCase.references) {
      assert.ok(CLINICAL_REFERENCE_BY_ID.has(referenceId), `${clinicalCase.caseId}: ${referenceId}`);
    }
    const diagnosisIds = new Set(clinicalCase.differentialDiagnoses.map((item) => item.diagnosisId));
    assert.ok(diagnosisIds.has(clinicalCase.correctDiagnosis.diagnosisId), clinicalCase.caseId);
    assert.equal(new Set(clinicalCase.investigations.map((item) => item.testId)).size, clinicalCase.investigations.length);
  }
});

test('safe DTOs contain no answer-key fields', () => {
  const forbiddenKeys = new Set([
    'correctDiagnosis', 'differentialDiagnoses', 'assessmentRubric', 'medicationExpectations',
    'criticalFailureRules', 'result', 'structuredResult', 'postSubmissionExplanation',
    'supportsDiagnosisIds', 'arguesAgainstDiagnosisIds', 'rationale',
  ]);
  const inspect = (value: unknown): void => {
    if (!value || typeof value !== 'object') return;
    if (Array.isArray(value)) {
      value.forEach(inspect);
      return;
    }
    for (const [key, nested] of Object.entries(value)) {
      assert.equal(forbiddenKeys.has(key), false, `safe DTO leaked ${key}`);
      inspect(nested);
    }
  };

  CLINICAL_CASES.forEach((clinicalCase) => {
    inspect(toSafeCaseSummary(clinicalCase));
    inspect(toSafeEncounterCase(clinicalCase));
  });
});
