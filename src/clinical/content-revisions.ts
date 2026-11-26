import content from './content-revisions.json' with { type: 'json' };

/** Canonical authoring records. Pending synthetic facts never enter runtime. */
export const CONTENT_REVISIONS = content;
export const activeHistoryFor = (caseId: string) => content.history.filter((row) => row.caseId === caseId
  && row.provenance === 'existing-authored-fact' && row.runtimeEligibility === 'source-reuse');
export const historyScopesFor = (caseId: string) => content.historyScopes.filter((row) => row.caseId === caseId);
export const selectionOverridesFor = (caseId: string) => content.investigationSelectionOverrides.filter((row) => row.caseId === caseId);
export const preReviewContentVersionFor = (caseId: string) => activeHistoryFor(caseId).length || historyScopesFor(caseId).length || selectionOverridesFor(caseId).length ? '1.2.0' : '1.1.0';
export const contentVersionFor = (_caseId: string) => '1.3.0';
