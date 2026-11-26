import { useState } from 'react';
import { investigationResultText } from '../../clinical/investigations';
import { testById } from '../../data/tests';
import type { ActivePatient } from '../../game/types';
import { validInvestigationResult } from '../../clinical/investigationResultValidation';
import { ImageInvestigation } from './ImageInvestigation';
import type { AttemptOrder } from '../../clinical/investigationApi';

type ResultsPatient = Pick<ActivePatient, 'completedTestIds' | 'investigationOrders' | 'orderedTestIds'> & { investigationAttemptId?: string | null };
type Props = { patient: ResultsPatient; onRetry?: (testId: string) => Promise<void>; onOrder?: (order: AttemptOrder) => void; learningOnly?: boolean };

export function ResultsTab({ patient, onRetry, onOrder, learningOnly = false }: Props) {
  const [retrying, setRetrying] = useState<string[]>([]);
  const [opened, setOpened] = useState<string[]>([]);
  const completed = new Set(patient.completedTestIds);
  if (!patient.orderedTestIds.length) return <p>No tests ordered yet — head to <strong>Order tests</strong>.</p>;
  return <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
    {patient.orderedTestIds.map((tid) => {
      const test = testById(tid);
      const order = patient.investigationOrders.find((item) => item.investigationId === tid);
      const result = order?.resultSnapshot;
      const protectedImage = order?.image?.state === 'released';
      const malformed = Boolean(result && !protectedImage && (result.structuredResult
        ? !validInvestigationResult(result.structuredResult) : !result.resultText.trim()));
      const report = completed.has(tid) && result && !malformed && !protectedImage ? investigationResultText(result.structuredResult, result.resultText) : '';
      const imaging = test?.category === 'imaging' || tid === 'ecg';
      const status = malformed ? 'Report data is incomplete or invalid. Retry loading the report.'
        : order?.status === 'error' ? 'Technical result-loading failure. No clinical conclusion has been inferred.'
        : order?.status === 'unavailable' ? order.statusDetail ?? 'No result is available; its reason was not recorded.'
        : 'Pending result. No report has been released yet.';
      return <details key={tid} className="plush" style={{ padding: 12, background: 'white' }} onToggle={(event) => {
        const open = event.currentTarget.open;
        setOpened((ids) => open ? [...new Set([...ids, tid])] : ids.filter((id) => id !== tid));
      }}>
        <summary style={{ cursor: 'pointer', fontWeight: 800 }}>{test?.name ?? result?.name ?? `Unknown investigation (${tid})`} <span style={{ fontSize: 12 }}>{order?.status ?? 'pending'}</span></summary>
        {protectedImage && order && patient.investigationAttemptId && onOrder
          ? opened.includes(tid) && <ImageInvestigation key={`${patient.investigationAttemptId}:${order.orderId}`} attemptId={patient.investigationAttemptId} order={order} onOrder={onOrder} learningOnly={learningOnly} />
          : <>
            {imaging && completed.has(tid) && order?.status !== 'unavailable' && <p>Educational image not available or not released under the clinical review policy. Use the available case-specific written report without an assistance penalty.</p>}
            <div className="investigation-report">{order?.status === 'error' ? `${status}${report ? `\nPreviously loaded report:\n${report}` : ''}` : report || status}</div>
          </>}
        {(malformed || order?.status === 'error' || !report && !protectedImage && order?.status !== 'unavailable') && onRetry && <button type="button" disabled={retrying.includes(tid)} onClick={() => {
          setRetrying((ids) => [...ids, tid]);
          void onRetry(tid).finally(() => setRetrying((ids) => ids.filter((id) => id !== tid)));
        }}>{retrying.includes(tid) ? 'Loading report…' : 'Retry loading report'}</button>}
      </details>;
    })}
  </div>;
}

export function FrozenResults({ patient }: { patient: ResultsPatient }) {
  const [orders, setOrders] = useState(patient.investigationOrders);
  return <ResultsTab patient={{ ...patient, investigationOrders: orders }} learningOnly onOrder={(order) => setOrders((rows) => rows.map((row) => row.orderId === order.orderId ? order : row))} />;
}
