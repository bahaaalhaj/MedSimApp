import { capabilities } from '../deploymentCapabilities';
import { useEffect, useState } from 'react';
import { useScreen } from '../game/store';

const MUTED_KEY = 'medsim:music-muted';
const VOLUME = 0.18;
function readMuted(): boolean { try { return localStorage.getItem(MUTED_KEY) === '1'; } catch { return false; } }
function writeMuted(value: boolean) { try { localStorage.setItem(MUTED_KEY, value ? '1' : '0'); } catch { /* non-fatal */ } }

export class MusicController {
  private audio: HTMLAudioElement | null = null;
  private muted = readMuted();
  private readonly foreground = new Set<string>();
  private initialized = false;
  private ensure() {
    if (this.audio) return this.audio;
    const audio = new Audio('/medsim.mp3');
    audio.loop = true; audio.preload = 'auto'; audio.volume = 0;
    if (import.meta.env.DEV) ['play', 'pause', 'ended', 'stalled', 'error'].forEach((event) => audio.addEventListener(event, () => console.debug('[MedSim music]', { event, time: audio.currentTime })));
    this.audio = audio;
    return audio;
  }
  init() {
    if (this.initialized) return;
    this.initialized = true;
    window.addEventListener('click', this.start, true);
    window.addEventListener('pointerup', this.start, { passive: true, capture: true });
    window.addEventListener('keydown', this.start, true);
    this.ensure();
    void this.play();
  }
  private start = () => { void this.play(); };
  dispose() {
    window.removeEventListener('click', this.start, { capture: true });
    window.removeEventListener('pointerup', this.start, { capture: true });
    window.removeEventListener('keydown', this.start, { capture: true });
    this.initialized = false;
    this.audio?.pause();
  }
  async play() {
    const audio = this.ensure();
    if (this.muted || this.foreground.size) return;
    audio.volume = VOLUME;
    try { await audio.play(); } catch { /* retry on a later user gesture */ }
  }
  setMuted(value: boolean) {
    this.muted = value; writeMuted(value);
    if (value) this.silence(); else void this.play();
  }
  setSpeaking(value: boolean, sourceId = 'legacy') {
    if (value) this.foreground.add(sourceId); else this.foreground.delete(sourceId);
    if (this.foreground.size) this.silence(); else void this.play();
  }
  private silence() {
    if (!this.audio) return;
    this.audio.volume = 0;
    this.audio.pause();
  }
}
const music = new MusicController();

export function BackgroundMusic() {
  const screen = useScreen();
  useEffect(() => {
    if (!capabilities().audio) return;
    const onPatientAudio = (event: Event) => {
      const detail = (event as CustomEvent<{ speaking?: boolean; sourceId?: string; turnId?: string }>).detail;
      music.setSpeaking(Boolean(detail?.speaking), detail?.sourceId ?? detail?.turnId);
    };
    window.addEventListener('medsim:patient-audio', onPatientAudio);
    music.init();
    return () => { window.removeEventListener('medsim:patient-audio', onPatientAudio); music.dispose(); };
  }, []);
  return screen === 'auth' || screen === 'onboarding' ? <MusicToggle floating /> : null;
}

/** Header controls participate in layout so they cannot cover profile/logout. */
export function MusicToggle({ floating = false }: { floating?: boolean }) {
  return capabilities().audio ? <EnabledMusicToggle floating={floating} /> : null;
}

function EnabledMusicToggle({ floating = false }: { floating?: boolean }) {
  const [userMuted, setUserMuted] = useState(readMuted);
  return <button type="button" onClick={() => { const next = !userMuted; setUserMuted(next); music.setMuted(next); }} title={userMuted ? 'Music muted — click to unmute' : 'Music on — click to mute'} aria-label={userMuted ? 'Unmute music' : 'Mute music'} style={{ ...(floating ? { position: 'fixed', top: 18, right: 18, zIndex: 1000 } as const : {}), flexShrink: 0, width: 36, height: 36, borderRadius: '50%', border: '3px solid var(--line)', background: userMuted ? 'var(--cream)' : 'var(--butter)', boxShadow: '0 2px 0 var(--line)', cursor: 'pointer', fontSize: 16, fontFamily: 'inherit', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 0 }}><span aria-hidden style={{ lineHeight: 1 }}>{userMuted ? '🔇' : '🎵'}</span></button>;
}
