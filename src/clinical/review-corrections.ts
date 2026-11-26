import corrections from './review-corrections.json' with { type: 'json' };
import sources from './content-sources.json' with { type: 'json' };
import type { ClinicalCase, CaseInvestigation, ClinicalReference } from './types.ts';

export const REVIEW_CORRECTIONS = corrections;
export const INVESTIGATION_ID_MIGRATIONS: Record<string, Record<string, string>> = {
  'card-003': { bnp: 'nt-probnp' },
  'uro-006': { 'us-pelvis': 'us-scrotum-doppler' },
  'rheum-005': { 'mri-lspine': 'mri-inflammatory-back-pain' },
};
export function correctedSeverity(caseId: string, original: 'stable' | 'urgent' | 'critical') {
  return (corrections.severity as Record<string, typeof original>)[caseId] ?? original;
}
export function correctedReference(reference: ClinicalReference): ClinicalReference {
  const patch = (corrections.references as Record<string, Partial<ClinicalReference>>)[reference.referenceId];
  const result = { ...reference, ...patch };
  if (reference.publicationYear === 2026 && !patch?.publicationYear && reference.version?.startsWith('Live publisher')) {
    const source = sources.find((row) => row.referenceId === `CF-${reference.referenceId}` && row.verificationStatus === 'source-verified');
    if (source?.publicationYear) {
      result.publicationYear = source.publicationYear;
      result.version = source.version;
      result.notes += ` Bibliographic dates reconciled with ${source.referenceId}; publication, update and access dates are separate.`;
    } else {
      delete result.publicationYear;
      result.version = 'Publication/update year not independently verified; access date is recorded separately.';
      result.notes += ' The former blanket 2026 publication year was an access-year placeholder and has been removed pending source reconciliation.';
    }
  }
  return result;
}
/** New definitions only. Never mutate retained versions or reinterpret old IDs. */
export function applyReviewCorrections(original: ClinicalCase): ClinicalCase {
  const item = structuredClone(original);
  item.caseVersion = '1.3.0';
  if (item.references.includes('NICE-CG146')) {
    // Bibliographic replacement only; the queued clinical reconciliation remains.
    const replace = (value: unknown): unknown => Array.isArray(value) ? value.map(replace)
      : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).map(([key, field]) => [key, replace(field)]))
      : value === 'NICE-CG146' ? 'CF-NICE-NG259' : value;
    Object.assign(item, replace(item));
  }
  const patches = (corrections.investigations as Record<string, Record<string, Partial<CaseInvestigation>>>)[item.caseId] ?? {};
  item.investigations = item.investigations.map((investigation) => {
    const patch = patches[investigation.testId] ?? {};
    const canonicalId = INVESTIGATION_ID_MIGRATIONS[item.caseId]?.[investigation.testId];
    const result = { ...investigation, ...patch, ...(canonicalId ? { testId: canonicalId, aliases: [investigation.testId] } : {}) };
    if (patch.role === 'conditional') result.classification = 'useful';
    if (patch.structuredResult?.kind === 'report') result.result = patch.structuredResult.report;
    // The old generator linked every normal report to arbitrary alternatives.
    // A normal generic investigation is not a disease-specific exclusion rule.
    if (!investigation.abnormal) {
      result.arguesAgainstDiagnosisIds = [];
      result.limitations = [...result.limitations, 'Normal generic laboratory results must not be used as a stand-alone disease-specific exclusion rule.'];
    }
    return result;
  });
  const management = (corrections.management as Record<string, { summary?: string; nonPharmacologicalReplacement?: string }>)[item.caseId];
  if (management) {
    if (management.summary) item.managementPlan.summary = management.summary;
    if (management.nonPharmacologicalReplacement) item.managementPlan.nonPharmacological = item.managementPlan.nonPharmacological.map((text) => text === 'Agree condition-appropriate self-care and follow-up' ? management.nonPharmacologicalReplacement! : text);
  }
  item.changeSummary = 'Version 1.3.0: workbook corrections, distinct assay/anatomical investigation IDs with legacy aliases, and removal of unsupported automatic normal-result exclusion links. Rubric weights and clinical approval gates retained.';
  return item;
}
