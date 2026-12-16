import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { runInNewContext } from 'node:vm';
import { transformSync } from 'esbuild';
import { PatientAudioPreferences } from '../../src/voice/PatientAudioPreferences.ts';

const code = transformSync(readFileSync(resolve(import.meta.dirname, '../../src/components/BackgroundMusic.tsx'), 'utf8'), {
  loader: 'tsx', format: 'cjs', define: { 'import.meta.env.DEV': 'false' },
}).code;
const flush = () => new Promise<void>((done) => setImmediate(done));

function fixture(muted = false) {
  const events = new EventTarget();
  const saved = new Map<string, string>([['medsim:music-muted', muted ? '1' : '0']]);
  let allowed = false;
  const audio = { volume: 0, paused: true, plays: 0, loop: false, preload: '',
    play: async () => { audio.plays++; if (!allowed) throw new DOMException('Autoplay blocked', 'NotAllowedError'); audio.paused = false; },
    pause: () => { audio.paused = true; },
  };
  const module = { exports: {} as { MusicController: new () => {
    init(): void; dispose(): void; setMuted(value: boolean): void; setSpeaking(value: boolean, sourceId?: string): void;
  } } };
  runInNewContext(code, { module, exports: module.exports, require: () => ({}),
    Audio: function () { return audio; }, window: events,
    localStorage: { getItem: (key: string) => saved.get(key) ?? null, setItem: (key: string, value: string) => saved.set(key, value) },
  });
  const music = new module.exports.MusicController();
  return { music, audio, saved, gesture: (type: string) => { allowed = true; events.dispatchEvent(new Event(type)); } };
}

test('music attempts autoplay and recovers on click, pointer release, Enter/Space keydown without the toggle', async () => {
  for (const type of ['click', 'pointerup', 'keydown']) {
    const f = fixture(); f.music.init(); await flush();
    assert.equal(f.audio.plays, 1); assert.equal(f.audio.paused, true);
    f.gesture(type); await flush();
    assert.equal(f.audio.paused, false); assert.equal(f.audio.volume, 0.18);
    f.music.dispose();
    const count = f.audio.plays; f.gesture(type); await flush();
    assert.equal(f.audio.plays, count);
  }
});

test('saved mute and manual mute survive gestures and foreground completion', async () => {
  const f = fixture(true); f.music.init(); f.gesture('click'); await flush();
  assert.equal(f.audio.plays, 0);
  f.music.setMuted(false); await flush(); assert.equal(f.audio.paused, false);
  f.music.setMuted(true); f.gesture('keydown');
  f.music.setSpeaking(true, 'speech'); f.music.setSpeaking(false, 'speech'); await flush();
  assert.equal(f.audio.paused, true); assert.equal(f.audio.volume, 0);
  assert.equal(f.saved.get('medsim:music-muted'), '1');
  f.music.dispose();
});

test('overlapping foreground sources fully silence music until the last source ends or stops', async () => {
  const f = fixture(); f.music.init(); f.gesture('click'); await flush();
  f.music.setSpeaking(true, 'first'); f.music.setSpeaking(true, 'second');
  assert.equal(f.audio.volume, 0); assert.equal(f.audio.paused, true);
  const count = f.audio.plays;
  f.music.setSpeaking(false, 'first'); f.gesture('click'); await flush();
  assert.equal(f.audio.plays, count); assert.equal(f.audio.paused, true);
  f.music.setSpeaking(false, 'second'); await flush();
  assert.equal(f.audio.paused, false); assert.equal(f.audio.volume, 0.18);
  f.music.dispose();
});

test('unset patient volume uses the audible default while explicit zero and mute remain respected', () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const saved = new Map<string, string>();
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: (key: string) => saved.get(key) ?? null, setItem: (key: string, value: string) => saved.set(key, value),
  } });
  try {
    assert.equal(new PatientAudioPreferences().getVolume(), 0.85);
    saved.set('medsim:patient-volume', '0'); saved.set('medsim:patient-muted', '1');
    const preferences = new PatientAudioPreferences();
    assert.equal(preferences.getVolume(), 0); assert.equal(preferences.isMuted(), true);
  } finally {
    if (original) Object.defineProperty(globalThis, 'localStorage', original);
    else Reflect.deleteProperty(globalThis, 'localStorage');
  }
});
