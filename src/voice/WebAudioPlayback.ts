import { PatientAudioPreferences } from './PatientAudioPreferences';
import { emitPatientSpeaking } from './patientLipSync';

let nextSourceId = 0;

/** Owns Web Audio nodes and guarantees active sources are disconnected on stop/disposal. */
export class WebAudioPlayback {
  private readonly gain: GainNode;
  private readonly analyser: AnalyserNode;
  private readonly ampBuf: Uint8Array;
  private source: AudioBufferSourceNode | null = null;
  private activeTurnId: string | null = null;
  private playbackResolve: (() => void) | null = null;
  private readonly sourceId = `patient-playback-${++nextSourceId}`;
  private pendingPlayback: (() => void) | null = null;
  private playGeneration = 0;
  private disposed = false;
  private onGesture = () => {
    if (this.audioCtx.state !== 'running') void this.enable().catch(() => { /* Keep text/decoded audio available if policy still blocks playback. */ });
  };

  constructor(private readonly audioCtx: AudioContext, private readonly preferences: PatientAudioPreferences) {
    this.gain = audioCtx.createGain();
    this.analyser = audioCtx.createAnalyser();
    this.analyser.fftSize = 256;
    this.analyser.smoothingTimeConstant = 0.55;
    this.gain.connect(this.analyser);
    this.analyser.connect(audioCtx.destination);
    this.ampBuf = new Uint8Array(this.analyser.frequencyBinCount);
    this.applyGain();
    window.addEventListener('click', this.onGesture, true);
    window.addEventListener('pointerup', this.onGesture, { passive: true, capture: true });
    window.addEventListener('keydown', this.onGesture, true);
  }

  getMouthAmplitude(): number {
    if (!this.source || this.preferences.isMuted()) return 0;
    this.analyser.getByteTimeDomainData(this.ampBuf as Uint8Array<ArrayBuffer>);
    let total = 0;
    for (const sample of this.ampBuf) { const centered = (sample - 128) / 128; total += centered * centered; }
    return Math.min(1, Math.sqrt(total / this.ampBuf.length) * 3.2);
  }

  applyGain() { this.gain.gain.value = this.preferences.isMuted() ? 0 : this.preferences.getVolume(); }

  async enable() {
    if (this.disposed) return;
    await this.audioCtx.resume();
    if (this.disposed) return;
    if (this.audioCtx.state !== 'running') throw new Error('Use an interaction or Enable audio to allow playback. Text remains available.');
    this.pendingPlayback?.();
  }

  async play(buffer: AudioBuffer, turnId: string, onStarted: () => void): Promise<void> {
    if (this.disposed) return;
    const generation = ++this.playGeneration;
    if (this.audioCtx.state !== 'running') await this.waitForInteraction();
    if (this.disposed || generation !== this.playGeneration) return;
    const source = this.audioCtx.createBufferSource();
    source.buffer = buffer;
    source.connect(this.gain);
    const done = new Promise<void>((resolve) => { this.playbackResolve = resolve; });
    source.onended = () => {
      if (this.source === source) {
        source.disconnect();
        this.source = null;
        this.activeTurnId = null;
        emitPatientSpeaking(false, turnId, this.sourceId);
      }
      this.playbackResolve?.();
      this.playbackResolve = null;
    };
    this.source = source;
    this.activeTurnId = turnId;
    try { source.start(); }
    catch (error) { this.stop(); throw error; }
    onStarted();
    emitPatientSpeaking(true, turnId, this.sourceId);
    await done;
  }

  /** Keep the decoded buffer in play() while policy blocks playback, not synthesis. */
  private waitForInteraction(): Promise<void> {
    return new Promise((resolve, reject) => {
      const finish = (error?: Error) => {
        this.audioCtx.removeEventListener('statechange', onState);
        this.pendingPlayback = null;
        if (error) reject(error); else resolve();
      };
      const onState = () => {
        if (this.audioCtx.state === 'running') finish();
        else if (this.audioCtx.state === 'closed') {
          finish(new Error('Patient audio context closed. Re-enter the consultation to enable audio.'));
        }
      };
      this.pendingPlayback = finish;
      this.audioCtx.addEventListener('statechange', onState);
      onState();
    });
  }

  stop(): string | null {
    this.playGeneration++;
    this.pendingPlayback?.();
    const current = this.source;
    const turnId = this.activeTurnId;
    this.source = null;
    this.activeTurnId = null;
    if (current) {
      current.onended = null;
      try { current.stop(); } catch { /* already stopped */ }
      current.disconnect();
      emitPatientSpeaking(false, turnId ?? undefined, this.sourceId);
    }
    this.playbackResolve?.();
    this.playbackResolve = null;
    return turnId;
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.stop();
    window.removeEventListener('click', this.onGesture, { capture: true });
    window.removeEventListener('pointerup', this.onGesture, { capture: true });
    window.removeEventListener('keydown', this.onGesture, { capture: true });
    this.gain.disconnect();
    this.analyser.disconnect();
  }
}
