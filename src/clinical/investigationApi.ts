import type { ActivePatient } from '../game/types.ts';
import { runAttemptOperation } from './attemptQueue.ts';
import { z } from 'zod';
import { investigationResultSchema } from './investigationResultValidation.ts';

type Catalogue = ActivePatient['investigationCatalogue'];
export type AttemptOrder = ActivePatient['investigationOrders'][number];

const orderSchema = z.object({
  orderId: z.string().min(1), investigationId: z.string().min(1),
  orderedAt: z.number().finite(), availableAt: z.number().finite(),
  status: z.enum(['pending', 'available', 'unavailable', 'error']), indication: z.string(),
  statusDetail: z.string().nullable().optional(),
  image: z.object({ state: z.enum(['released', 'fallback']), deliveryToken: z.string().min(20), deliveryState: z.string().nullable().optional(), explanationRevealed: z.boolean(), pendingRequestId: z.string().nullable().optional(), disclosure: z.string(), explanationCount: z.number().int().nonnegative().optional(), deduction: z.number().min(0).max(3).optional() }).optional(),
  statusReason: z.enum(['not-modeled', 'not-indicated', 'indication-required', 'pending', 'technical-failure']).nullable().optional(),
  resultSnapshot: z.object({
    investigationId: z.string(), name: z.string(), category: z.string(),
    structuredResult: investigationResultSchema.optional(), resultText: z.string(),
    abnormal: z.boolean().nullable(), verificationStatus: z.enum(['source-verified', 'unresolved']), scoreable: z.boolean(),
  }).optional(),
});

export function validateAttemptOrder(value: unknown, investigationId?: string, orderId?: string, requireResult = false): AttemptOrder {
  const parsed = orderSchema.safeParse(value);
  if (!parsed.success || (investigationId && parsed.data.investigationId !== investigationId)
    || (orderId && parsed.data.orderId !== orderId)
    || (requireResult && parsed.data.status === 'available' && !parsed.data.resultSnapshot)
    || (parsed.data.resultSnapshot && (parsed.data.status !== 'available' || parsed.data.resultSnapshot.investigationId !== parsed.data.investigationId))) {
    throw new Error('The investigation service returned incomplete or invalid data. Retry loading the result.');
  }
  return parsed.data as AttemptOrder;
}

export class AttemptRequestError extends Error {
  readonly status: number;
  constructor(message: string, status: number) { super(message); this.status = status; }
}

async function parse<T>(response: Response): Promise<T> {
  if (!response.ok) throw new AttemptRequestError((await response.json().catch(() => null))?.detail ?? `Request failed (${response.status})`, response.status);
  return response.json() as Promise<T>;
}

export async function createInvestigationAttempt(
  caseId: string,
  caseVersion: string,
  variantSeed: string,
  clientAttemptId: string,
  patientProfile: { displayName: string; age: number; chiefComplaint: string },
): Promise<{ attemptId: string; investigations: Catalogue; openingGreeting: string; evidenceVersion: 2 }> {
  return parse(await fetch('/api/attempts', {
    method: 'POST', credentials: 'include', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ caseId, caseVersion, variantSeed, clientAttemptId, patientProfile, evidenceVersion: 2, dialogueDeliveryVersion: 1 }),
  }));
}

export async function orderInvestigation(attemptId: string, investigationId: string, indication = ''): Promise<AttemptOrder> {
  return runAttemptOperation(attemptId, async () => validateAttemptOrder(await parse<unknown>(await fetch(`/api/attempts/${encodeURIComponent(attemptId)}/investigations/orders`, {
    method: 'POST', credentials: 'include', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ investigationId, indication }),
  })), investigationId));
}

export async function getInvestigationResult(attemptId: string, orderId: string, signal?: AbortSignal): Promise<AttemptOrder> {
  return runAttemptOperation(attemptId, async () => validateAttemptOrder(await parse<unknown>(await fetch(`/api/attempts/${encodeURIComponent(attemptId)}/investigations/${encodeURIComponent(orderId)}`, { credentials: 'include', signal })), undefined, orderId, true), signal);
}

export function imageUrl(attemptId: string, orderId: string): string {
  return `/api/attempts/${encodeURIComponent(attemptId)}/investigations/${encodeURIComponent(orderId)}/image`;
}

export async function imageReceipt(attemptId: string, orderId: string, deliveryToken: string, state: 'ready' | 'load-failed' | 'decode-failed' | 'inaccessible', signal?: AbortSignal) {
  return runAttemptOperation(attemptId, async () => validateAttemptOrder(await parse(await fetch(`${imageUrl(attemptId, orderId).replace(/\/image$/, '')}/image-receipt`, {
    method: 'POST', credentials: 'include', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ deliveryToken, state }), signal,
  })), undefined, orderId, true), signal);
}

/** One queue slot covers response consumption and receipt. Failed receipts are
 * reconciled by request-ID replay, never a fresh charge or client-side count. */
export async function revealImageExplanation(attemptId: string, orderId: string, requestId: string, signal?: AbortSignal): Promise<{ order?: AttemptOrder; explanation?: string }> {
  return runAttemptOperation(attemptId, async () => {
    const base = imageUrl(attemptId, orderId).replace(/\/image$/, '');
    const reply = z.object({ requestId: z.string().min(12), explanation: z.string().min(1), learningOnly: z.boolean() }).parse(await parse(await fetch(`${base}/explanation`, {
      method: 'POST', credentials: 'include', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ requestId, confirmed: true }), signal,
    })));
    if (reply.learningOnly) return { explanation: reply.explanation };
    const order = validateAttemptOrder(await parse(await fetch(`${base}/explanation-receipt`, {
      method: 'POST', credentials: 'include', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ requestId: reply.requestId }), signal,
    })), undefined, orderId, true);
    return { order };
  }, signal);
}

export async function recordExamination(attemptId: string, actionId: string, performedAt: number, signal?: AbortSignal) {
  return runAttemptOperation(attemptId, async () => parse<{ actionId: string; performedAt: number; attemptId: string }>(await fetch(`/api/attempts/${encodeURIComponent(attemptId)}/examinations`, {
    method: 'POST', credentials: 'include', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ actionId, performedAt }), signal,
  })), signal);
}

export async function submitDiagnosis(attemptId: string, diagnosisId: string, signal?: AbortSignal) {
  return runAttemptOperation(attemptId, async () => parse<{ submittedDiagnosisId: string; correctDiagnosisId: string; diagnosisWasCorrect: boolean }>(await fetch(`/api/attempts/${encodeURIComponent(attemptId)}/diagnosis`, {
    method: 'POST', credentials: 'include', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ diagnosisId }), signal,
  })), signal);
}

export async function recordPrescription(attemptId: string, prescription: { medicationId: string; dose: string; duration: string; prescribedAt: number }, signal?: AbortSignal) {
  return runAttemptOperation(attemptId, async () => parse<typeof prescription>(await fetch(`/api/attempts/${encodeURIComponent(attemptId)}/prescriptions`, {
    method: 'POST', credentials: 'include', headers: { 'content-type': 'application/json' },
    body: JSON.stringify(prescription), signal,
  })), signal);
}

export async function recordCompletion(attemptId: string, completion: { summaryCompleted: boolean; safetyNettingCompleted: boolean; ideasConcernsExpectationsCompleted: boolean }, signal?: AbortSignal) {
  return runAttemptOperation(attemptId, async () => parse<typeof completion>(await fetch(`/api/attempts/${encodeURIComponent(attemptId)}/completion`, {
    method: 'POST', credentials: 'include', headers: { 'content-type': 'application/json' },
    body: JSON.stringify(completion), signal,
  })), signal);
}
