import { TESTS, testById } from '../data/tests.ts';
import { validInvestigationResult } from './investigationResultValidation.ts';
import type { DifferentialDiagnosis, CaseInvestigation, InvestigationCategory, InvestigationResult } from './types.ts';

const MICROBIOLOGY = new Set(['urine-cx', 'blood-cx', 'stool-cx', 'strep-radt', 'flu-swab', 'covid-swab', 'h-pylori', 'hiv', 'hep-b', 'hep-c', 'rpr']);
const CARDIAC = new Set(['ecg', 'echo', 'troponin', 'bnp', 'nt-probnp']);
const PHYSIOLOGICAL = new Set(['peak-flow', 'spirometry', 'audiometry', 'eeg', 'emg-ncs', 'visual-field']);
const PATHOLOGY = new Set(['skin-biopsy', 'pap-smear']);
const BEDSIDE = new Set(['glucose', 'urine-hcg', 'pocus', 'fundoscopy']);
const IMAGING_PREFIXES = ['xr-', 'ct-', 'mri-', 'us-'];
const IMAGING = new Set(['cxr', 'kub', 'echo', 'dexa', 'mammogram', 'oct']);

export function investigationCategory(testId: string): InvestigationCategory {
  if (MICROBIOLOGY.has(testId)) return 'microbiology';
  if (CARDIAC.has(testId)) return 'cardiac';
  if (PHYSIOLOGICAL.has(testId)) return 'physiological';
  if (PATHOLOGY.has(testId)) return 'pathology';
  if (BEDSIDE.has(testId)) return 'bedside';
  if (IMAGING.has(testId) || IMAGING_PREFIXES.some((prefix) => testId.startsWith(prefix))) return 'imaging';
  return 'laboratory';
}

function abnormality(abnormal: boolean, result: string): 'normal' | 'abnormal' | 'positive' | 'negative' | 'indeterminate' {
  if (/\b(negative|not detected|non-reactive)\b/i.test(result)) return 'negative';
  if (/\b(positive|detected|reactive)\b/i.test(result)) return 'positive';
  if (/\b(indeterminate|equivocal)\b/i.test(result)) return 'indeterminate';
  return abnormal ? 'abnormal' : 'normal';
}

// Decimal/grouped values with a single optional sentence terminator. Never
// accept a malformed numeric token by parsing only its valid prefix.
export function parseAuthoredNumber(token: string): number | undefined {
  const value = token.replace(/\.$/, '');
  if (!/^[+-]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?$/.test(value)) return undefined;
  const numeric = Number(value.replace(/,/g, ''));
  return Number.isFinite(numeric) ? numeric : undefined;
}

export function asStructuredResult(testId: string, report: string, abnormal: boolean): InvestigationResult {
  const components: import('./types.ts').InvestigationPanelComponent[] = [];
  // A unit must be explicit in the same source measurement. Legacy unqualified
  // Hb/Cr/glucose values remain narrative, pending clinical/unit review.
  const specs: Array<[string, string, string, string, number]> = [
    ['cbc', 'Haemoglobin', '(?:Hgb|Hb|haemoglobin)', 'g/L', 1],
    ['cbc', 'Haemoglobin', '(?:Hgb|Hb|haemoglobin)', 'g/dL', 10],
    ['cbc', 'MCV', 'MCV', 'fL', 1],
    ['cbc', 'Neutrophils', 'neutrophils?', '%', 1],
    ['cbc', 'Eosinophils', 'eosinophils?', '%', 1],
    ['bmp', 'Sodium', '(?:Na|sodium)', 'mmol/L', 1],
    ['bmp', 'Potassium', '(?:K|potassium)', 'mmol/L', 1],
    ['bmp', 'Creatinine', '(?:Cr|creatinine)', '(?:µ|μ|u)mol/L', 1],
    ['bmp', 'Creatinine', '(?:Cr|creatinine)', 'mg/dL', 88.4],
    ['bmp', 'Glucose', 'glucose', 'mmol/L', 1],
    ['bmp', 'Glucose', 'glucose', 'mg/dL', 1 / 18],
    ['abg', 'Arterial pCO2', 'pCO2', 'mmHg', 0.133322],
    ['abg', 'Arterial pO2', 'pO2', 'mmHg', 0.133322],
    ['abg', 'Arterial pCO2', 'pCO2', 'kPa', 1],
    ['abg', 'Arterial pO2', 'pO2', 'kPa', 1],
    ['glucose', 'Glucose', '(?:glucose)?', 'mmol/L', 1],
    ['glucose', 'Glucose', '(?:glucose)?', 'mg/dL', 1 / 18],
  ];
  for (const [id, label, name, unitPattern, factor] of specs) {
    if (id !== testId) continue;
    const match = report.match(new RegExp(`\\b${name}\\s*[:=]?\\s*([+-]?[\\d.,]+)\\s*${unitPattern}(?![a-z])`, 'i'));
    const value = match && parseAuthoredNumber(match[1]);
    if (value === undefined || value === null) continue;
    const unit = label === 'Haemoglobin' ? 'g/L' : label === 'Creatinine' ? 'µmol/L' : label === 'Glucose' ? 'mmol/L' : label.startsWith('Arterial') ? 'kPa' : unitPattern;
    components.push({ analyteId: label.toLowerCase().replace(/ /g, '-'), label,
      value: Math.round(value * factor * 100) / 100, unit,
      // Overall report abnormality cannot establish an individual analyte flag.
      abnormality: 'indeterminate' });
  }
  if (components.length) return { kind: 'panel', components, summary: report };
  return { kind: 'report', report, abnormality: abnormality(abnormal, report) };
}

const LEARNER_REPORT_CORRECTIONS: Record<string, string> = {
  'ctv-003:cxr': 'Right lung re-expanded; small apical bleb and no recurrent pleural air are seen.',
  'ctv-003:ct-chest': 'Apical blebs in the right upper lobe with a small residual apical pleural-air pocket.',
  'nsg-006:mri-brain': 'Disproportionate ventriculomegaly with effacement of the high-convexity sulci and a callosal angle below 90 degrees.',
};

export function buildCaseInvestigations(args: {
  caseId: string;
  caseVersion: string;
  tests: Array<{ testId: string; result: string; abnormal: boolean }>;
  differentials: DifferentialDiagnosis[];
  rubricCriterionId: string;
  referenceId: string;
  timeCritical: boolean;
}): CaseInvestigation[] {
  const correctId = args.differentials.find((item) => item.isCorrect)?.diagnosisId;
  const modeled = args.tests.map((item, index): CaseInvestigation => {
    const learnerResult = LEARNER_REPORT_CORRECTIONS[`${args.caseId}:${item.testId}`] ?? item.result;
    const structuredResult = asStructuredResult(item.testId, learnerResult, item.abnormal);
    const catalogue = testById(item.testId);
    const imagingDelayRisk = index > 0 && args.timeCritical && ['ct-head', 'ct-abdomen', 'ct-angio', 'mri-brain', 'mri-cspine', 'mri-lspine', 'us-pelvis'].includes(item.testId);
    const role = imagingDelayRisk ? 'potentially-harmful' : index === 0 ? 'essential' : index === 1 ? 'useful' : index === 2 ? 'conditional' : 'optional';
    // The linked pathway source supports the investigation concept, not the
    // exact synthetic result wording. Keep every migrated value unresolved
    // and unscoreable until a qualified reviewer signs off the conversion.
    const verificationStatus = 'unresolved' as const;
    return {
      testId: item.testId,
      name: catalogue?.name ?? item.testId,
      category: investigationCategory(item.testId),
      role,
      reason: imagingDelayRisk
        ? 'May be considered only if it does not delay the time-critical specialist pathway.'
        : role === 'essential'
          ? 'Core investigation for this simulated presentation and its immediate safety assessment.'
          : 'Can refine the differential diagnosis or establish a useful baseline when clinically justified.',
      availability: imagingDelayRisk || role === 'conditional' ? 'conditional' : 'available-if-ordered',
      classification: imagingDelayRisk ? 'potentially-harmful' : role === 'essential' ? 'essential' : 'useful',
      structuredResult,
      result: investigationResultText(structuredResult, learnerResult),
      abnormal: item.abnormal,
      turnaroundSec: catalogue?.turnaroundSec ?? 60,
      prerequisite: imagingDelayRisk ? 'Order only after immediate escalation; it must not delay definitive assessment.' : role === 'conditional' ? 'Requires a case-specific indication established from the history or examination.' : undefined,
      learnerSafeSummary: 'A case-specific simulated result will be released only after this investigation is ordered.',
      postSubmissionExplanation: 'Interpret this result with the history, examination, pre-test probability, and the stated limitations.',
      supportsDiagnosisIds: item.abnormal && correctId ? [correctId] : [],
      arguesAgainstDiagnosisIds: item.abnormal ? [] : args.differentials.filter((d) => !d.isCorrect).slice(0, 2).map((d) => d.diagnosisId),
      limitations: ['A single investigation cannot confirm or exclude every diagnosis in the differential.', 'Synthetic values are formative and are not clinical guidance.'],
      verificationStatus,
      scoreable: false,
      rubricCriterionIds: [args.rubricCriterionId],
      referenceIds: [args.referenceId],
    };
  });
  const existing = new Set(modeled.map((item) => item.testId));
  const unavailable = (testId: string, role: 'conditional' | 'optional' | 'not-indicated' | 'potentially-harmful', availability: 'conditional' | 'not-modeled' | 'not-indicated', reason: string, prerequisite?: string): CaseInvestigation => ({
    testId, name: testById(testId)?.name ?? testId, category: investigationCategory(testId), role,
    reason, availability, classification: role === 'potentially-harmful' ? 'potentially-harmful' : role === 'not-indicated' ? 'unnecessary' : 'useful',
    result: '', abnormal: false, turnaroundSec: testById(testId)?.turnaroundSec ?? 60, prerequisite,
    learnerSafeSummary: availability === 'not-indicated' ? 'No result is generated because this investigation is not indicated in the modeled context.' : 'This investigation is explicitly unavailable unless its stated condition is met.',
    postSubmissionExplanation: 'Investigation selection depends on clinical indication and whether the result would change management.',
    supportsDiagnosisIds: [], arguesAgainstDiagnosisIds: [], limitations: ['No simulated result is available in the current modeled context.'],
    verificationStatus: 'unresolved', scoreable: false, rubricCriterionIds: [args.rubricCriterionId], referenceIds: [args.referenceId],
  });
  const addMissingRole = (role: 'conditional' | 'optional') => {
    if (modeled.some((item) => item.role === role)) return;
    const candidate = TESTS.find((item) => !existing.has(item.id));
    if (!candidate) return;
    existing.add(candidate.id);
    modeled.push(unavailable(candidate.id, role, role === 'conditional' ? 'conditional' : 'not-modeled', role === 'conditional' ? 'Appropriate only if a new case-specific trigger emerges.' : 'A reasonable lower-yield option, but no result is modeled for this case version.', role === 'conditional' ? 'Requires a relevant trigger from history or examination.' : undefined));
  };
  addMissingRole('conditional');
  addMissingRole('optional');
  const inappropriateId = ['ana', 'ct-angio', 'blood-cx', 'mri-brain', 'psa'].find((id) => !existing.has(id))!;
  const catalogue = testById(inappropriateId)!;
  modeled.push(unavailable(inappropriateId, 'not-indicated', 'not-indicated', `${catalogue.name} is not routinely indicated for the modeled presentation without an additional specific clinical trigger.`));
  if (args.timeCritical) {
    const delayId = ['mri-brain', 'ct-abdomen', 'ct-angio', 'us-pelvis'].find((id) => !existing.has(id) && id !== inappropriateId);
    if (delayId) modeled.push(unavailable(delayId, 'potentially-harmful', 'not-indicated', 'This investigation may dangerously delay immediate stabilization or specialist assessment.', 'Escalate and stabilize first; do not wait for this result.'));
  }
  return modeled;
}

export function investigationResultText(result: InvestigationResult | undefined, fallback = ''): string {
  if (!result) return typeof fallback === 'string' ? fallback : 'Result data is incomplete or invalid. Retry loading the report.';
  if (!validInvestigationResult(result)) return 'Result data is incomplete or invalid. Request the report again; no value has been inferred.';
  if (result.kind === 'numeric') return `${result.value} ${result.unit}`.trim();
  if (result.kind === 'panel') return [result.summary, ...result.components.map((c) => `${c.label}: ${c.value}${c.unit ? ` ${c.unit}` : ''}`)].filter(Boolean).join('\n');
  if (result.kind === 'score') return `${result.scale}: ${result.score}. ${result.interpretation}`;
  return result.report;
}
