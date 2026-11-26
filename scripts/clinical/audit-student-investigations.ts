import { mkdirSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { CLINICAL_CASES, getServerPatientSource } from '../../src/clinical/cases.ts';
import { TESTS } from '../../src/data/tests.ts';
import { validInvestigationResult } from '../../src/clinical/investigationResultValidation.ts';

const baseline = JSON.parse(execFileSync('git', ['show', '37d168e:docs/generated/investigation-manifest.server.json'], { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 }));
const baselineNulls: Array<{ caseId: string; testId: string; component: string }> = [];
for (const c of baseline.cases) for (const item of c.investigations) for (const component of item.structuredResult?.components ?? []) {
  if (component.value === null) baselineNulls.push({ caseId: c.caseId, testId: item.testId, component: component.label });
}
const cases = CLINICAL_CASES.map((c) => {
  const source = getServerPatientSource(c.caseId)!;
  const ids = new Set(c.investigations.map((i) => i.testId));
  return {
    caseId: c.caseId, clinicalReview: 'required; no new clinical approval',
    existing: c.investigations.map((i) => ({
      testId: i.testId, name: i.name, availability: i.availability, role: i.role,
      sourceReport: source.testResults.find((r) => r.testId === i.testId)?.result ?? null,
      structuredResult: i.structuredResult ?? null,
      representationChanged: JSON.stringify(i.structuredResult) !== JSON.stringify(baseline.cases.find((item: { caseId: string }) => item.caseId === c.caseId)?.investigations.find((item: { testId: string }) => item.testId === i.testId)?.structuredResult),
      valid: i.structuredResult ? validInvestigationResult(i.structuredResult) : null,
      review: i.verificationStatus, scoreable: i.scoreable,
      needsReview: ['Clinical results, component names, units and indication require qualified review.',
        'Existing roles/availability come from ordering/placeholder rules; verify clinical applicability.',
        ...(i.structuredResult?.kind === 'report' && /\d/.test(i.structuredResult.report) ? ['Numeric narrative retained; review units/context before structuring.'] : [])],
    })),
    notRepresentedInCase: TESTS.filter((t) => !ids.has(t.id)).map((t) => t.id),
    potentiallyMissing: c.caseId === 'gi-004' ? [{
      proposal: 'Case-specific total IgA and IgA tTG serology; review IDs, gluten exposure, results and local pathway.',
      source: 'https://www.nice.org.uk/guidance/ng20/chapter/recommendations#serological-testing-for-coeliac-disease',
      recommendation: 'NG20 1.2.2', accessed: '2026-11-26',
      rationale: 'Authored chronic GI symptoms, weight loss and family history warrant reviewer assessment against the diagnostic pathway.',
      decision: 'awaiting-qualified-clinician; no result authored; no score change',
    }] : [],
    remainingCoverageReview: 'Clinician must assess missing investigations; an empty proposal list does not imply complete coverage.',
  };
});
mkdirSync('docs/development/student-feedback', { recursive: true });
writeFileSync('docs/development/student-feedback/investigation-audit.server.json', JSON.stringify({
  baselineCommit: '37d168e', baselineNulls, cases,
  summary: { cases: cases.length, investigations: cases.reduce((n, c) => n + c.existing.length, 0),
    invalidResults: cases.flatMap((c) => c.existing).filter((i) => i.valid === false).length },
}, null, 2) + '\n');
console.log(`Audited ${cases.length} cases; baseline ${baselineNulls.length} null components across ${new Set(baselineNulls.map((i) => i.caseId)).size} cases.`);
