import type { CaseEvaluationInput } from '../../agents/evaluationSchema';

/** Presentation only: use the stored scores and criteria, including old policies. */
export function feedbackSummary(evaluation: CaseEvaluationInput) {
  const scores = Object.values(evaluation.domain_scores);
  const raw = evaluation.image_assistance?.final_score ?? scores.reduce((sum, score) => sum + score.raw, 0);
  const max = scores.reduce((sum, score) => sum + score.max, 0);
  const priorities = evaluation.criteria.filter((criterion) => criterion.verdict !== 'met')
    .map((criterion, index) => ({ criterion, index }))
    .sort((a, b) => Number(b.criterion.verdict === 'missed') - Number(a.criterion.verdict === 'missed')
      || (b.criterion.weight ?? 0) - (a.criterion.weight ?? 0) || a.index - b.index)
    .slice(0, 3).map(({ criterion }) => criterion);
  return { raw, max, percentage: max > 0 ? (100 * raw / max).toFixed(1) : null, priorities };
}
