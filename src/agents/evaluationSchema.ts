import { z } from 'zod';

export const verdictBand = z.enum(['clear-fail', 'borderline', 'satisfactory', 'good', 'excellent']);
const domainScore = z.object({ raw: z.number(), max: z.number(), verdict: verdictBand });
export const criterionResult = z.object({
  criterion_id: z.string().min(1),
  title: z.string().min(1).optional(),
  weight: z.number().nonnegative().optional(),
  domain: z.enum(['data_gathering', 'clinical_management', 'interpersonal']),
  verdict: z.enum(['met', 'partially-met', 'missed']),
  evidence: z.string().min(1),
  evidence_ids: z.array(z.string()).optional(),
  guideline_ref: z.string().nullable().optional(),
});
const safetyBreach = z.object({ what: z.string().min(1), guideline_ref: z.string().nullable().optional() });
const generation = z.object({
  mode: z.enum(['model-assisted', 'local-assisted', 'deterministic-fallback']),
  error_category: z.string().nullable(),
  provider: z.string(),
  configured_model: z.string().nullable(),
  actual_model: z.string().nullable(),
  request_id: z.string(),
});
export const imageAssistanceSummary = z.object({
  policy: z.literal('image-explanation-assistance-v1'), base_score: z.number().finite().min(0).max(85),
  explanation_count: z.number().int().nonnegative(), deduction: z.number().min(0).max(3),
  final_score: z.number().finite().nonnegative(), maximum: z.literal(85),
  events: z.array(z.object({ schemaVersion: z.literal('1.0.0'), policy: z.literal('image-explanation-assistance-v1'),
    requestId: z.string().min(12), caseId: z.string(), caseVersion: z.string(), investigationId: z.string(),
    requestedAt: z.number().finite(), deliveryState: z.literal('accepted'), acceptedAt: z.number().finite(), chargeable: z.boolean(),
  }).strict()),
}).strict().superRefine((value, context) => {
  const keys = new Set(value.events.filter((event) => event.chargeable).map((event) => `${event.caseVersion}:${event.investigationId}`));
  if (value.explanation_count !== keys.size || value.deduction !== Math.min(3, .5 * keys.size)
    || value.final_score !== Math.max(0, value.base_score - value.deduction)) context.addIssue({ code: 'custom', message: 'Inconsistent image assistance adjustment' });
});
const postSubmissionReference = z.object({
  referenceId: z.string(),
  organization: z.string(),
  title: z.string(),
  publicationYear: z.number().optional(),
  version: z.string().optional(),
  url: z.string(),
  accessedAt: z.string(),
  verificationStatus: z.enum(['unverified', 'source-verified', 'clinician-verified', 'superseded']),
});

export const consultationManagementAssessment = z.object({
  version: z.literal('1.0.0'),
  mode: z.literal('formative-observation'),
  affects_clinical_score: z.literal(false),
  time_policy: z.literal('context-only'),
  overall: z.enum(['documented', 'review-recommended', 'partial-evidence']),
  indicators: z.array(z.object({
    id: z.enum(['focused-questioning', 'repetition-review', 'priority-sequencing', 'plan-and-safety']),
    status: z.enum(['documented', 'review-recommended', 'not-assessable']),
    evidence: z.string().min(1).max(1000),
    counts: z.record(z.number().int().nonnegative()),
    evidence_refs: z.array(z.string().max(160)).max(64),
  }).strict()).length(4).refine((rows) => new Set(rows.map((row) => row.id)).size === 4),
  limitations: z.array(z.string().max(500)).max(8),
}).strict();

/** The browser validates the backend result again before rendering or persisting it. */
export const caseEvaluationInput = z.object({
  case_id: z.string().min(1),
  global_rating: verdictBand,
  domain_scores: z.object({
    data_gathering: domainScore,
    clinical_management: domainScore,
    interpersonal: domainScore,
  }),
  criteria: z.array(criterionResult),
  assessment_scope: z.object({
    policy: z.literal('examination-excluded-v1'),
    excluded_criteria: z.array(z.object({
      criterion_id: z.string().min(1), title: z.string().min(1),
      domain: z.enum(['data_gathering', 'clinical_management', 'interpersonal']),
      original_weight: z.number().nonnegative(), reason: z.string().min(1),
    })),
  }).optional(),
  safety_breach: safetyBreach.nullable().optional(),
  highlights: z.array(z.string()),
  improvements: z.array(z.string()),
  narrative: z.string().min(1),
  generation,
  image_assistance: imageAssistanceSummary.optional(),
  consultation_management: consultationManagementAssessment.optional(),
  consultation_timing: z.object({
    elapsed_ms: z.number().finite().nonnegative(),
    elapsed_minutes: z.number().finite().nonnegative(),
    source: z.literal('client-observed'),
    scored: z.literal(false),
  }).optional(),
  post_submission: z.object({
    correctDiagnosis: z.object({ diagnosisId: z.string(), label: z.string() }),
    references: z.array(postSubmissionReference),
  }).nullable().optional(),
  diagnosis_result: z.object({
    submitted_diagnosis_id: z.string().nullable(),
    correct_diagnosis_id: z.string(),
    diagnosis_was_correct: z.boolean(),
  }).optional(),
}).superRefine((value, context) => {
  if (!value.image_assistance) return;
  const scores = Object.values(value.domain_scores);
  if (scores.reduce((sum, score) => sum + score.raw, 0) !== value.image_assistance.base_score
    || scores.reduce((sum, score) => sum + score.max, 0) !== 85
    || value.image_assistance.events.some((event) => event.caseId !== value.case_id)) context.addIssue({ code: 'custom', message: 'Assistance adjustment does not match the stored base assessment' });
});

export type CaseEvaluationInput = z.infer<typeof caseEvaluationInput>;
export type CriterionResult = z.infer<typeof criterionResult>;
export type DomainScore = z.infer<typeof domainScore>;
export type VerdictBand = z.infer<typeof verdictBand>;
export type ConsultationManagementAssessment = z.infer<typeof consultationManagementAssessment>;
