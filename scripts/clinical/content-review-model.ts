import { CONTENT_REVISIONS, contentVersionFor } from '../../src/clinical/content-revisions.ts';
import sources from '../../src/clinical/content-sources.json' with { type: 'json' };
import { CONTENT_BASE_CASES } from '../../src/clinical/cases.ts';

const encode = (value: unknown) => JSON.stringify(value);
const base = new Map(CONTENT_BASE_CASES.map((item) => [item.caseId, item]));

/** Review-only data. Nothing here is imported by the learner or server runtime. */
export function buildContentReviewRows() {
  const changes: Array<Record<string, string | boolean>> = [];
  const add = (caseId: string, field: string, previous: unknown, proposed: unknown, provenance: string,
    referenceIds: string[], section: string, reviewStatus: string, eligibility: string, proposedVersion: string) => {
    changes.push({ case_id: caseId, changed_field: field, previous_state: encode(previous), new_content: encode(proposed),
      provenance, reference_ids: encode(referenceIds), source_section: section, review_status: reviewStatus,
      runtime_eligibility: eligibility, previous_case_version: '1.1.0', current_case_version: contentVersionFor(caseId),
      proposed_case_version: proposedVersion, scoreable: false });
  };
  for (const row of CONTENT_REVISIONS.history) add(row.caseId, `dialogueHistory[${row.id}]`,
    { focusedFact: 'absent', authoredSource: row.sourceField, authoredExcerpt: row.sourceExcerpt }, row, row.provenance, [],
    'Existing authored case field; no external clinical claim', row.reviewStatus, row.runtimeEligibility, contentVersionFor(row.caseId));
  for (const row of CONTENT_REVISIONS.historyScopes) add(row.caseId, `history[${row.sourceQuestionId}].temporalScope`,
    'Implicit subject', row, 'existing-authored-fact', [], 'Existing history question and answer',
    'source-reuse-not-new-clinical-approval', 'source-reuse', contentVersionFor(row.caseId));
  for (const row of CONTENT_REVISIONS.investigationSelectionOverrides) add(row.caseId, `investigations[${row.testId}].selection`,
    base.get(row.caseId)!.investigations.find((item) => item.testId === row.testId), row, row.provenance, [row.referenceId],
    row.sourceSection, row.reviewStatus, row.runtimeEligibility, contentVersionFor(row.caseId));
  for (const draft of CONTENT_REVISIONS.draftCases) {
    for (const fact of draft.history) add(draft.caseId, `draftHistory[${fact.id}]`, 'Not separately documented', fact,
      fact.provenance, [], 'Fictional patient value; CG138 supports asking about context, not this answer', fact.reviewStatus,
      draft.runtimeEligibility, draft.proposedCaseVersion);
    for (const investigation of draft.investigationDrafts) add(draft.caseId, `draftInvestigations[${investigation.testId}]`,
      'No modeled case-specific result for this separate test', investigation, 'synthetic-scenario-detail + external-clinical-knowledge',
      investigation.referenceIds, investigation.sourceSection, investigation.reviewStatus, investigation.runtimeEligibility, draft.proposedCaseVersion);
  }
  const sourceMap = changes.flatMap((change) => (JSON.parse(change.reference_ids) as string[]).map((id) => {
    const source = sources.find((item) => item.referenceId === id)!;
    return { case_id: change.case_id, changed_field: change.changed_field, reference_id: id, source_section: change.source_section,
      supported_content: 'Test selection/conditions only. Patient values are explicitly fictional.', organization: source.organization,
      title: source.title, version: source.version, url: source.url, accessed_at: source.accessedAt,
      source_status: source.verificationStatus, applicability: source.notes };
  }));
  const queue = CONTENT_REVISIONS.draftCases.map((draft) => ({ case_id: draft.caseId,
    current_case_version: contentVersionFor(draft.caseId), proposed_case_version: draft.proposedCaseVersion,
    history_drafts: draft.history.length, investigation_drafts: draft.investigationDrafts.length,
    pathway_comparison: draft.pathwayReview.comparison, reference_ids: encode(draft.pathwayReview.referenceIds),
    source_section: draft.pathwayReview.sourceSection, required_action: draft.pathwayReview.qualifiedReviewAction,
    runtime_eligibility: draft.runtimeEligibility, reviewer_id: draft.reviewerId, reviewer_name: draft.reviewerName,
    reviewed_at: draft.reviewedAt, review_status: draft.reviewStatus,
  }));
  return { changes, sourceMap, queue };
}
