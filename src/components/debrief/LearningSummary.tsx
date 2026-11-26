import type { CaseEvaluationInput } from '../../agents/evaluationSchema';
import { feedbackSummary } from './feedbackSummary';

export function LearningSummary({ evaluation }: { evaluation: CaseEvaluationInput }) {
  const { raw, max, percentage, priorities } = feedbackSummary(evaluation);
  const diagnosis = evaluation.diagnosis_result;
  return <>
    <section className="plush" aria-label="Assessment summary" style={{ padding: 18, marginBottom: 18 }}>
      <h1 style={{ fontSize: 28 }}>Your consultation</h1>
      <p><strong>{diagnosis ? !diagnosis.submitted_diagnosis_id ? 'Diagnosis not submitted' : diagnosis.diagnosis_was_correct ? 'Diagnosis correct' : 'Diagnosis needs review' : 'Diagnosis outcome not recorded'}</strong>
        {evaluation.post_submission && <> · {evaluation.post_submission.correctDiagnosis.label}</>}</p>
      <p style={{ fontSize: 22, fontWeight: 900 }}>{raw}/{max} points{percentage !== null && <> · {percentage}%</>}</p>
      <p>Overall assessment: {evaluation.global_rating.replace(/-/g, ' ')}</p>
      <p style={{ marginBottom: 0, fontSize: 13 }}>{evaluation.assessment_scope
        ? 'Assessment uses recorded history, clinical management and communication evidence. Investigation limitations remain part of the stored rubric. Examination is unavailable and not assessed.'
        : 'Assessment uses the rubric and evidence stored with this encounter.'} Duration is not scored. Unrecorded actions cannot establish competence.</p>
    </section>
    {priorities.length > 0 && <section aria-label="Priority improvements" style={{ marginBottom: 18 }}>
      <h2 style={{ fontSize: 22, marginBottom: 12 }}>Focus on next time</h2>
      <div style={{ display: 'grid', gap: 12 }}>{priorities.map((criterion) => <article className="plush" key={criterion.criterion_id} style={{ padding: 16 }}>
        <h3 style={{ fontSize: 17 }}>{criterion.title ?? 'Review this assessment criterion'}</h3>
        <p><strong>{criterion.verdict === 'missed' ? 'Missing evidence' : 'Incomplete evidence'}:</strong> {criterion.evidence}</p>
        <p><strong>Why it matters:</strong> This criterion contributes to {criterion.domain.replace(/_/g, ' ')}{criterion.weight !== undefined ? ` (${criterion.weight} possible points)` : ''}.</p>
        <p style={{ marginBottom: 0 }}><strong>Next attempt:</strong> {criterion.title ?? 'Review the criterion and its evidence below'}, and record the relevant history or action.</p>
      </article>)}</div>
    </section>}
    {evaluation.highlights.length > 0 && <section className="plush" aria-label="Strengths" style={{ padding: 18, marginBottom: 18, background: 'var(--mint)' }}>
      <h2 style={{ fontSize: 20 }}>Strengths</h2>
      <ul style={{ paddingLeft: 20 }}>{evaluation.highlights.map((item, index) => <li key={index}>{item}</li>)}</ul>
    </section>}
  </>;
}
