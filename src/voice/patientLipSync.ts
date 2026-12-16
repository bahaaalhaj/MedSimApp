export function emitPatientSpeaking(speaking: boolean, turnId?: string, sourceId?: string) {
  window.dispatchEvent(new CustomEvent('medsim:patient-audio', { detail: { speaking, ...(turnId ? { turnId } : {}), ...(sourceId ? { sourceId } : {}) } }));
}
