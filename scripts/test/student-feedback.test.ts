import assert from 'node:assert/strict';
import test from 'node:test';
import { buildSync } from 'esbuild';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import { createElement, type ComponentType } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { CLINICAL_CASES } from '../../src/clinical/cases.ts';
import { asStructuredResult, investigationResultText, parseAuthoredNumber } from '../../src/clinical/investigations.ts';
import { validInvestigationResult } from '../../src/clinical/investigationResultValidation.ts';
import { validateAttemptOrder, getInvestigationResult } from '../../src/clinical/investigationApi.ts';
import { appendInvestigationError, replaceInvestigationOrder } from '../../src/game/investigationState.ts';
import type { ActivePatient } from '../../src/game/types.ts';
import { feedbackSummary } from '../../src/components/debrief/feedbackSummary.ts';
import type { CaseEvaluationInput } from '../../src/agents/evaluationSchema.ts';

test('decimal punctuation, grouping and invalid numeric tokens are distinguished', () => {
  for (const [source, expected] of [['10.8.', 10.8], ['1,234.5.', 1234.5], ['-2.4', -2.4], ['0.', 0]] as const) assert.equal(parseAuthoredNumber(source), expected);
  for (const source of ['NaN', 'Infinity', '10.8..', '1,23', '10.8.4', '2mg', '']) assert.equal(parseAuthoredNumber(source), undefined, source);
});

test('explicit units determine conversion; unqualified values and anemia narrative survive', () => {
  const report = 'Microcytic anemia, Hgb 10.8.';
  const ryan = CLINICAL_CASES.find((c) => c.caseId === 'gi-004')!.investigations.find((i) => i.testId === 'cbc')!;
  assert.deepEqual(ryan.structuredResult, { kind: 'report', report, abnormality: 'abnormal' });
  assert.equal(investigationResultText(ryan.structuredResult), report);
  const converted = asStructuredResult('cbc', 'Microcytic anemia, Hgb 10.8 g/dL.', true);
  assert.equal(converted.kind, 'panel');
  if (converted.kind === 'panel') {
    assert.equal(converted.components[0].value, 108);
    assert.equal(converted.components[0].unit, 'g/L');
    assert.equal(converted.components[0].abnormality, 'indeterminate');
    assert.match(investigationResultText(converted), /Microcytic anemia/);
  }
  assert.equal(asStructuredResult('bmp', 'Cr 1.2.', true).kind, 'report');
  const si = asStructuredResult('bmp', 'Cr 12 umol/L.', true);
  assert.equal(si.kind === 'panel' && si.components[0].value, 12, 'magnitude does not select a unit');
  assert.equal(asStructuredResult('cbc', 'Hgb 10.8.3 g/dL.', true).kind, 'report');
  for (const testId of ['hiv', 'hep-b', 'hep-c']) {
    assert.deepEqual(asStructuredResult(testId, 'Non-reactive', false), { kind: 'report', report: 'Non-reactive', abnormality: 'negative' });
  }
});

test('every assignable generated result validates before and after JSON export', () => {
  for (const c of CLINICAL_CASES) for (const i of c.investigations) if (i.structuredResult) {
    assert.ok(validInvestigationResult(i.structuredResult), `${c.caseId}/${i.testId}`);
    assert.ok(validInvestigationResult(JSON.parse(JSON.stringify(i.structuredResult))));
    assert.equal(i.scoreable, false);
  }
});

test('invalid values and panels are rejected and old snapshots render without null units', () => {
  for (const value of [NaN, Infinity, -Infinity, null, '10.8.', 'NaN', 'Infinity']) {
    const numeric = { kind: 'numeric', value, unit: 'g/L', abnormality: 'abnormal' };
    const panel = { kind: 'panel', components: [{ analyteId: 'hb', label: 'Hb', value, unit: 'g/L', abnormality: 'abnormal' }] };
    assert.equal(validInvestigationResult(numeric), false);
    assert.equal(validInvestigationResult(panel), false);
    assert.doesNotMatch(investigationResultText(panel as never), /null g\/L|NaN|Infinity/);
  }
  assert.equal(validInvestigationResult({ kind: 'panel', components: null }), false);
});

test('order boundaries reject incomplete, cross-order and malformed result responses', () => {
  const order = { orderId: 'order', investigationId: 'cbc', orderedAt: 1, availableAt: 2, status: 'pending', indication: '' };
  assert.equal(validateAttemptOrder(order, 'cbc').status, 'pending');
  assert.throws(() => validateAttemptOrder({}, 'cbc'), /invalid data/);
  assert.throws(() => validateAttemptOrder(order, 'bmp'), /invalid data/);
  assert.throws(() => validateAttemptOrder(order, undefined, 'other'), /invalid data/);
  assert.throws(() => validateAttemptOrder({ ...order, status: 'available' }, undefined, 'order', true), /invalid data/);
  assert.throws(() => validateAttemptOrder({ ...order, resultSnapshot: { structuredResult: { kind: 'panel', components: null } } }), /invalid data/);
});

test('interrupted result requests can be manually retried with the same ID and no duplicate evidence', async () => {
  const originalFetch = globalThis.fetch;
  const order = { orderId: 'same-order', investigationId: 'cbc', orderedAt: 1, availableAt: 2, status: 'pending' as const, indication: '' };
  const patient = { investigationOrders: [order], completedTestIds: [], orderedTestIds: ['cbc'], transcript: [{ content: 'preserved' }] } as unknown as ActivePatient;
  let calls = 0;
  globalThis.fetch = async (url, init) => {
    assert.match(String(url), /same-order$/);
    assert.equal(init?.method, undefined, 'retry is a result GET');
    if (++calls === 1) throw new TypeError('Scripted network interruption');
    return Response.json({ ...order, status: 'error', statusReason: 'technical-failure' });
  };
  try {
    await assert.rejects(getInvestigationResult('attempt', 'same-order'), /network interruption/);
    const failed = appendInvestigationError(patient, 'cbc', '', 1000);
    assert.equal(failed.investigationOrders.length, 1);
    assert.equal(failed.investigationOrders[0].orderId, 'same-order');
    const result = await getInvestigationResult('attempt', 'same-order');
    const restored = replaceInvestigationOrder(failed, 'cbc', result);
    assert.equal(restored.investigationOrders.length, 1);
    assert.equal(restored.transcript, patient.transcript);
    assert.deepEqual(restored.orderedTestIds, ['cbc']);
  } finally { globalThis.fetch = originalFetch; }
});

test('all five result shapes validate and render only their permitted fields', () => {
  for (const result of [
    { kind: 'numeric', value: 4.2, unit: 'mmol/L', abnormality: 'indeterminate' },
    { kind: 'panel', components: [{ analyteId: 'fixture', label: 'Fixture', value: 'Negative', abnormality: 'negative' }] },
    { kind: 'report', report: 'Authored report.', abnormality: 'indeterminate' },
    { kind: 'score', score: 2, scale: 'Fixture scale', interpretation: 'Authored interpretation.', abnormality: 'indeterminate' },
    { kind: 'image', report: 'Authored image report.', abnormality: 'indeterminate' },
  ]) {
    assert.ok(validInvestigationResult(result));
    assert.equal(typeof investigationResultText(result as never), 'string');
  }
});

const evaluation: CaseEvaluationInput = {
  case_id: 'fixture', global_rating: 'borderline',
  domain_scores: { data_gathering: { raw: 25, max: 50, verdict: 'borderline' }, clinical_management: { raw: 10, max: 25, verdict: 'borderline' }, interpersonal: { raw: 5, max: 10, verdict: 'borderline' } },
  criteria: [{ criterion_id: 'missed', title: 'Ask the focused history', weight: 20, domain: 'data_gathering', verdict: 'missed', evidence: 'No focused history recorded.' }],
  highlights: [], improvements: [], narrative: 'Stored narrative.', safety_breach: { what: 'Recorded critical warning.' },
  generation: { mode: 'deterministic-fallback', error_category: null, provider: 'offline', configured_model: null, actual_model: null, request_id: 'private-support-id' },
};

test('debrief uses stored 85/100 maxima without mutating history or inventing priorities', () => {
  const before = JSON.stringify(evaluation);
  assert.deepEqual(feedbackSummary(evaluation), { raw: 40, max: 85, percentage: '47.1', priorities: evaluation.criteria });
  const old = structuredClone(evaluation); old.domain_scores.data_gathering.max = 65;
  assert.equal(feedbackSummary(old).max, 100);
  assert.equal(feedbackSummary({ ...old, criteria: [] }).priorities.length, 0);
  assert.equal(JSON.stringify(evaluation), before);
});

const bundle = buildSync({ stdin: { contents: `export * from './src/components/debrief/LearningSummary.tsx'; export * from './src/components/debrief/SafetyBreachBanner.tsx'; export * from './src/components/examine/ResultsTab.tsx';`, resolveDir: process.cwd(), loader: 'tsx' }, bundle: true, platform: 'node', format: 'cjs', write: false, external: ['react', 'react-dom', 'react-dom/server'], jsx: 'automatic' }).outputFiles[0].text;
const module = { exports: {} as Record<string, ComponentType<Record<string, unknown>>> };
runInNewContext(bundle, { module, exports: module.exports, require: createRequire(import.meta.url) });

test('summary priorities are limited to evidence; support IDs stay out of the summary', () => {
  const html = renderToStaticMarkup(createElement(module.exports.LearningSummary, { evaluation }));
  assert.match(html, /40\/85 points/); assert.match(html, /No focused history recorded/);
  assert.doesNotMatch(html, /private-support-id|<details/);
  const safety = renderToStaticMarkup(createElement(module.exports.SafetyBreachBanner, { description: evaluation.safety_breach!.what }));
  assert.match(safety, /role="alert"/); assert.doesNotMatch(safety, /<details/);
});

test('results render pending, unknown IDs, unavailable, technical and malformed states without a page exception', () => {
  for (const status of ['pending', 'unavailable', 'error', 'available']) {
    const html = renderToStaticMarkup(createElement(module.exports.ResultsTab, { patient: {
      orderedTestIds: ['unknown', 'cbc'], completedTestIds: ['cbc'], investigationOrders: [
        { investigationId: 'cbc', status, statusDetail: 'Scenario result is not modeled.', resultSnapshot: status === 'available' ? { structuredResult: { kind: 'panel', components: null } } : undefined },
      ],
    } }));
    assert.match(html, /Unknown investigation/); assert.doesNotMatch(html, /null g\/L/);
    if (status === 'error') assert.match(html, /Technical result-loading failure/);
  }
  const retained = renderToStaticMarkup(createElement(module.exports.ResultsTab, { patient: {
    orderedTestIds: ['cbc'], completedTestIds: ['cbc'], investigationOrders: [{ investigationId: 'cbc', status: 'error',
      resultSnapshot: { resultText: 'Previously released authored report.', abnormal: false } }],
  } }));
  assert.match(retained, /Technical result-loading failure/);
  assert.match(retained, /Previously loaded report/);
  assert.match(retained, /Previously released authored report/);
});
