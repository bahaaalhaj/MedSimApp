import { ActionChips } from './ActionChips';
import { CriterionCard, type CriterionCitation } from './CriterionCard';
import { DomainRing } from './DomainRing';
import { ConsultationManagement } from './ConsultationManagement';
import { FrozenResults } from '../examine/ResultsTab';
import type { CaseEvaluationInput, CriterionResult } from '../../agents/evaluationSchema';
import type { ActivePatient, LearnerPatientCase } from '../../game/types';
import { elapsedConsultationMs, formatConsultationTime, frozenConsultationTiming } from '../../game/consultationTiming';

interface EvaluationDetailsProps {
  evaluation: CaseEvaluationInput;
  patient: ActivePatient;
  c: LearnerPatientCase;
  resolveCitation: (guidelineRef: string | null | undefined) => CriterionCitation | undefined;
}

/** Renders learner-visible evaluation detail from values already resolved by the debrief screen. */
export function EvaluationDetails({ evaluation, patient, c, resolveCitation }: EvaluationDetailsProps) {
  const dgItems = evaluation.criteria.filter((x) => x.domain === 'data_gathering');
  const cmItems = evaluation.criteria.filter((x) => x.domain === 'clinical_management');
  const ipItems = evaluation.criteria.filter((x) => x.domain === 'interpersonal');
  const labelByCriterionId = new Map<string, string>();
  const elapsedMs = evaluation.consultation_timing?.elapsed_ms
    ?? (frozenConsultationTiming(patient) ? elapsedConsultationMs(patient) : null);
  const elapsedLabel = elapsedMs === null ? 'Duration not recorded' : `${formatConsultationTime(elapsedMs)} min:sec`;
  const postSubmission = evaluation.post_submission;
  const totalRaw = evaluation.image_assistance?.final_score ?? Object.values(evaluation.domain_scores).reduce((sum, score) => sum + score.raw, 0);
  const totalMax = Object.values(evaluation.domain_scores).reduce((sum, score) => sum + score.max, 0);

  return (
    <>
      <details className="plush debrief-details"><summary>Domain scores</summary><div>
        <p style={{ fontWeight: 800, marginTop: 0 }}>Raw points: {totalRaw}/{totalMax}{totalMax > 0 && <> · Normalized percentage: {(100 * totalRaw / totalMax).toFixed(1)}%</>}</p>
        {evaluation.image_assistance && <p>Base score: {evaluation.image_assistance.base_score}/{totalMax}. Distinct investigation explanations: {evaluation.image_assistance.explanation_count}. Assistance deduction: {evaluation.image_assistance.deduction} points (maximum 3). Final score: {evaluation.image_assistance.final_score}/{totalMax}. Domain weights and critical-fail rules are unchanged.</p>}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(220px, 100%), 1fr))', gap: 14 }}>
          {evaluation.domain_scores.data_gathering.max > 0 && <DomainRing label="Data gathering" score={evaluation.domain_scores.data_gathering} />}
          {evaluation.domain_scores.clinical_management.max > 0 && <DomainRing label="Clinical management" score={evaluation.domain_scores.clinical_management} />}
          {evaluation.domain_scores.interpersonal.max > 0 && <DomainRing label="Interpersonal" score={evaluation.domain_scores.interpersonal} />}
        </div>
      </div></details>

      <details className="plush debrief-details"><summary>Assessment scope and consultation observations</summary>
        <p>{evaluation.assessment_scope ? 'Examination is excluded from this stored assessment.' : 'This encounter retains its original assessment policy.'}</p>
        {evaluation.assessment_scope?.excluded_criteria.map((item) => <p key={item.criterion_id}>{item.title}: {item.original_weight} points excluded. {item.reason}</p>)}
        <ConsultationManagement assessment={evaluation.consultation_management} />
      </details>

      {(dgItems.length + cmItems.length + ipItems.length) > 0 && <details className="plush debrief-details"><summary>Criteria and evidence</summary>
        <div style={{ display: 'grid', gap: 16 }}>
          {dgItems.length > 0 && <CriterionGroup title="Data gathering" items={dgItems} labelMap={labelByCriterionId} resolveCitation={resolveCitation} />}
          {cmItems.length > 0 && <CriterionGroup title="Clinical management" items={cmItems} labelMap={labelByCriterionId} resolveCitation={resolveCitation} />}
          {ipItems.length > 0 && <CriterionGroup title="Interpersonal" items={ipItems} labelMap={labelByCriterionId} resolveCitation={resolveCitation} />}
        </div>
      </details>}

        <details className="plush debrief-details"><summary>Full feedback</summary>
        <p>{evaluation.narrative}</p>
        <ul>{evaluation.improvements.map((item, index) => <li key={index}>{item}</li>)}</ul>
      </details>

      <details className="plush debrief-details"><summary>Recorded actions and investigations</summary>
        <ActionChips patient={patient} c={c} />
        {patient.investigationAttemptId && Array.isArray(patient.investigationOrders) && Array.isArray(patient.orderedTestIds) && Array.isArray(patient.completedTestIds) && <details><summary>Review investigation results (free learning)</summary><FrozenResults key={patient.investigationAttemptId} patient={patient} /></details>}
      </details>

      {postSubmission && (
        <details className="plush debrief-details"><summary>Case version and references</summary>
          <div style={{ fontSize: 12, fontWeight: 800, marginBottom: 10 }}>
            Case {evaluation.case_id} v{patient.caseVersion} {'\u00B7'} rubric v{patient.rubricVersion} {'\u00B7'} Educational case {'\u00B7'} Source-backed formative case
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {postSubmission.references.map((reference) => (
              <a key={reference.referenceId} href={reference.url} target="_blank" rel="noreferrer" className="plush" style={{ padding: 10, color: 'var(--ink)', textDecoration: 'none', fontSize: 12 }}>
                <strong>{reference.organization}: {reference.title}</strong>
                <div style={{ color: 'var(--ink-2)', marginTop: 3 }}>{reference.version ?? reference.publicationYear} {'\u00B7'} {reference.verificationStatus} {'\u00B7'} accessed {reference.accessedAt}</div>
              </a>
            ))}
          </div>
          <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--ink-2)', marginTop: 10 }}>
            Source verification confirms metadata and link provenance; it does not constitute clinical approval of this case.
          </div>
        </details>
      )}

      <details className="plush debrief-details"><summary>Support and technical information</summary>
        <p>Feedback mode: {evaluation.generation.mode}</p>
        {evaluation.generation.error_category && <p>Optional model feedback unavailable: {evaluation.generation.error_category}. Deterministic grading was retained.</p>}
        <p>Support ID: {evaluation.generation.request_id}</p>
        {evaluation.assessment_scope && <p>Policy: {evaluation.assessment_scope.policy}</p>}
      <div className="plush" style={{ padding: 16, marginBottom: 22, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <div>
          <div style={{ fontWeight: 900, fontSize: 16 }}>Encounter</div>
          <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--ink-2)' }}>
            {`${elapsedLabel} \u00B7 ${patient.askedQuestionIds.length} history questions \u00B7 ${patient.orderedTestIds.length} tests \u00B7 ${patient.givenTreatmentIds.length} treatments`}
          </div>
          {elapsedMs !== null && <div style={{ fontSize: 11, color: 'var(--ink-2)', marginTop: 4 }}>No time limit · duration recorded, not scored.</div>}
        </div>
      </div></details>
    </>
  );
}

function CriterionGroup({ title, items, labelMap, resolveCitation }: { title: string; items: CriterionResult[]; labelMap: Map<string, string>; resolveCitation: EvaluationDetailsProps['resolveCitation'] }) {
  return (
    <div>
      <div style={{ fontSize: 11, fontWeight: 900, color: 'var(--ink-2)', marginBottom: 8, textTransform: 'uppercase', letterSpacing: '.05em' }}>{title}</div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {items.map((cr) => {
          const label = cr.title ?? labelMap.get(cr.criterion_id) ?? 'Assessment criterion';
          const cite = resolveCitation(cr.guideline_ref);
          return (
            <div key={cr.criterion_id}>
              <CriterionCard status={cr.verdict} text={label} evidence={cr.evidence} cite={cite} />
              <details style={{ marginLeft: 48, marginTop: -6, fontSize: 10, color: 'var(--ink-2)' }}>
                <summary>Technical evidence</summary>
                <div>ID: {cr.criterion_id}{cr.weight !== undefined ? ` \u00B7 weight ${cr.weight}` : ''}</div>
                {cr.evidence_ids?.length ? <div>{cr.evidence_ids.join(', ')}</div> : null}
              </details>
            </div>
          );
        })}
      </div>
    </div>
  );
}
