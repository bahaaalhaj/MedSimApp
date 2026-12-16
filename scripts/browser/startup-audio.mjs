/** Scoped acceptance against pilot_acceptance.py --serve-offline dist.
 * Uses disposable identities, scripted backend dialogue and a mocked tone WAV.
 * Autoplay rejection/resume blocking is injected deterministically; playback is native.
 * No hosted inference, personal browser profile or real Kokoro playback claim.
 * Supply MEDSIM_PLAYWRIGHT_MODULE / MEDSIM_TEST_CHROMIUM when needed.
 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { randomBytes } from 'node:crypto';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.MEDSIM_PLAYWRIGHT_MODULE || 'playwright');
const base = process.env.MEDSIM_BROWSER_BASE_URL || 'http://localhost:8788';
const offlineBase = process.env.MEDSIM_BROWSER_OFFLINE_BASE || base;
assert.deepEqual(await (await fetch(offlineBase + '/api/acceptance/offline')).json(),
  { offline: true, dialogue: 'scripted', evaluation: 'deterministic-only' });
const browser = await chromium.launch({ headless: true, args: ['--autoplay-policy=document-user-activation-required'],
  ...(process.env.MEDSIM_TEST_CHROMIUM ? { executablePath: process.env.MEDSIM_TEST_CHROMIUM } : {}) });

function wav() {
  const samples = 24000 * 8, buffer = Buffer.alloc(44 + samples * 2);
  buffer.write('RIFF'); buffer.writeUInt32LE(buffer.length - 8, 4); buffer.write('WAVEfmt ', 8);
  buffer.writeUInt32LE(16, 16); buffer.writeUInt16LE(1, 20); buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(24000, 24); buffer.writeUInt32LE(48000, 28); buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34); buffer.write('data', 36); buffer.writeUInt32LE(samples * 2, 40);
  for (let i = 0; i < samples; i++) buffer.writeInt16LE(Math.round(Math.sin(i * 2 * Math.PI * 220 / 24000) * 1000), 44 + i * 2);
  return buffer;
}
async function fixture({ guest = true, muted = false } = {}) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  if (offlineBase !== base) await context.route(/\/(api|agent)\//, async (route) => {
    const response = await route.fetch({ url: route.request().url().replace(base, offlineBase),
      headers: { ...route.request().headers(), origin: offlineBase, referer: offlineBase + '/' } });
    await route.fulfill({ response });
  });
  await context.addInitScript(({ guest, muted }) => {
    localStorage.setItem('medsim:onboarded', '1');
    if (guest) { localStorage.setItem('medsim:guest:active', '1'); localStorage.setItem('medsim:guest:id', 'startup-audio-test'); }
    // Set only on first load, so manual preference changes survive refresh.
    if (localStorage.getItem('medsim:music-muted') === null) localStorage.setItem('medsim:music-muted', muted ? '1' : '0');
    window.__audio = { contexts: [], music: [], starts: 0, stops: 0, blockResume: false, speaking: false, interacted: false };
    for (const type of ['click', 'pointerup', 'keydown']) window.addEventListener(type, (event) => {
      if (event.isTrusted) window.__audio.interacted = true;
    }, true);
    const OriginalAudio = window.Audio;
    window.Audio = class extends OriginalAudio {
      constructor(...args) { super(...args); window.__audio.music.push(this); }
      play() { return window.__audio.interacted ? super.play() : Promise.reject(new DOMException('Test autoplay block', 'NotAllowedError')); }
    };
    const OriginalContext = window.AudioContext;
    window.AudioContext = class extends OriginalContext {
      constructor(...args) { super(...args); window.__audio.contexts.push(this); }
      resume() { return window.__audio.blockResume ? Promise.reject(new DOMException('Test policy block', 'NotAllowedError')) : super.resume(); }
      createBufferSource() {
        const source = super.createBufferSource(), start = source.start.bind(source), stop = source.stop.bind(source);
        source.start = (...args) => { start(...args); window.__audio.starts++; };
        source.stop = (...args) => { stop(...args); window.__audio.stops++; };
        return source;
      }
    };
    window.addEventListener('medsim:patient-audio', (event) => { window.__audio.speaking = event.detail.speaking; });
    document.addEventListener('DOMContentLoaded', () => {
      const style = document.createElement('style'); style.textContent = '*,*::before,*::after{animation:none!important;transition:none!important}'; document.head.append(style);
    });
  }, { guest, muted });
  const audioRequests = [];
  await context.route('**/tts/synthesize', async (route) => {
    audioRequests.push(route.request().postDataJSON());
    await route.fulfill({ contentType: 'audio/wav', body: wav(), headers: { 'X-Patient-TTS-Cache': 'mocked-wav' } });
  });
  const page = await context.newPage(); page.setDefaultTimeout(20_000); page.setDefaultNavigationTimeout(60_000);
  const errors = []; page.on('pageerror', (error) => errors.push(error.message));
  page.on('dialog', (dialog) => dialog.accept());
  return { context, page, audioRequests, errors };
}
const screen = (page, name) => page.waitForURL((url) => url.hash.startsWith('#/' + name));
async function close(context) { await context.unrouteAll({ behavior: 'ignoreErrors' }); await context.close(); }
const musicPlaying = (page) => page.waitForFunction(() => window.__audio.music.length === 1 && !window.__audio.music[0].paused && window.__audio.music[0].volume > 0);
const musicSilent = (page) => page.waitForFunction(() => window.__audio.music[0].paused && window.__audio.music[0].volume === 0);
const speechStarted = (page, previous) => page.waitForFunction((previous) => window.__audio.starts > previous, previous);
async function chat(page) {
  await page.getByRole('button', { name: 'Examine patient', exact: true }).click();
  await page.getByRole('button', { name: 'Chat', exact: true }).click();
}
async function ask(page) {
  await page.getByLabel('Type a question for the patient').fill('When did it start?');
  await page.getByRole('button', { name: 'Ask', exact: true }).click();
}
async function block(page) {
  await page.evaluate(async () => { window.__audio.blockResume = true; await window.__audio.contexts.at(-1).suspend(); });
}
async function unblock(page) { await page.evaluate(() => { window.__audio.blockResume = false; }); }

try {
  for (const key of ['Enter', 'Space']) {
    const f = await fixture(); const { page } = f;
    await page.goto(base + '/?presentation=1#/encounter');
    await page.getByRole('button', { name: /Tap to begin/ }).waitFor();
    assert.equal(await page.evaluate(() => window.__audio.music[0].paused), true, 'Audible autoplay is blocked before interaction');
    await page.keyboard.press(key); await screen(page, 'gpRoom'); await musicPlaying(page);
    assert.equal(f.audioRequests.length, 0); assert.deepEqual(f.errors, []); await close(f.context);
  }
  console.log('PASS welcome Enter/Space starts blocked music without a toggle click');

  const f = await fixture(); const { page, context, audioRequests } = f;
  let recoveries = 0, creates = 0;
  page.on('request', (request) => {
    if (request.url().endsWith('/recovery')) recoveries++;
    if (request.url().endsWith('/api/attempts') && request.method() === 'POST') creates++;
  });
  await page.goto(base + '/?presentation=1');
  await page.getByRole('button', { name: /Tap to begin/ }).click(); await screen(page, 'gpRoom'); await musicPlaying(page);
  await page.getByText('Accept the next patient', { exact: true }).click(); await screen(page, 'encounter');
  await speechStarted(page, 0); await musicSilent(page);
  assert.equal(audioRequests.length, 1); assert.equal(audioRequests[0].isOpeningGreeting, true);
  await page.getByRole('button', { name: 'Mute music', exact: true }).click();
  await chat(page);
  await page.getByRole('button', { name: 'Skip', exact: true }).last().click(); await musicSilent(page);
  await page.getByTitle('Close (Esc)').click();
  await page.getByRole('button', { name: 'Unmute music', exact: true }).click(); await musicPlaying(page);
  await chat(page);
  let starts = await page.evaluate(() => window.__audio.starts);
  await page.getByRole('button', { name: 'Replay patient response', exact: true }).click();
  await speechStarted(page, starts); await musicSilent(page);
  assert.equal(audioRequests.length, 1, 'Replay reuses decoded greeting');
  await page.getByRole('button', { name: 'Skip', exact: true }).last().click(); await musicPlaying(page);
  starts = await page.evaluate(() => window.__audio.starts);
  await ask(page); await speechStarted(page, starts); await musicSilent(page);
  assert.equal(audioRequests.length, 2, 'Completed reply synthesizes automatically');
  await page.waitForFunction(() => !window.__audio.speaking); await musicPlaying(page);
  console.log('PASS greeting/reply autoplay, full music silence/end/stop resumption, manual mute, decoded replay');

  starts = await page.evaluate(() => window.__audio.starts);
  await block(page); await ask(page);
  await page.getByText('Audio: preparing', { exact: true }).last().waitFor();
  await page.waitForTimeout(300);
  assert.equal(audioRequests.length, 3); assert.equal(await page.evaluate(() => window.__audio.starts), starts);
  assert.ok(await page.getByLabel('Type a question for the patient').isVisible(), 'Text interface remains independent');
  await unblock(page); await page.keyboard.press('Shift'); await speechStarted(page, starts);
  assert.equal(audioRequests.length, 3, 'Interaction recovers playback without another synthesis');
  await page.getByRole('button', { name: 'Skip', exact: true }).last().click(); await musicPlaying(page);

  starts = await page.evaluate(() => window.__audio.starts);
  await block(page); await ask(page); await page.getByText('Audio: preparing', { exact: true }).last().waitFor();
  await page.getByRole('button', { name: 'Skip audio', exact: true }).first().click();
  await unblock(page); await page.keyboard.press('Shift'); await page.waitForTimeout(300);
  assert.equal(await page.evaluate(() => window.__audio.starts), starts, 'Skipped clip stays cancelled');
  const count = audioRequests.length;
  await page.getByRole('button', { name: 'Replay patient response', exact: true }).click(); await speechStarted(page, starts);
  assert.equal(audioRequests.length, count, 'Explicit replay after skip reuses decoded clip');
  await page.getByRole('button', { name: 'Skip', exact: true }).last().click();
  console.log('PASS blocked playback retains decoded clip, automatic recovery once, skip cancellation/replay');

  const attempt = await page.evaluate(() => history.state.medsim.attemptId);
  assert.ok(attempt);
  const beforeRefresh = audioRequests.length, beforeCreates = creates;
  await page.reload(); await page.getByRole('button', { name: 'Examine patient', exact: true }).waitFor();
  assert.equal(await page.evaluate(() => history.state.medsim.attemptId), attempt);
  assert.equal(creates, beforeCreates); assert.equal(audioRequests.length, beforeRefresh);
  assert.equal(await page.evaluate(() => window.__audio.starts), 0);
  const checkpoint = await page.evaluate(() => sessionStorage.getItem('medsim:recovery:guest:startup-audio-test'));
  await page.goto(base + '/#/splash');
  await page.getByRole('button', { name: /Tap to begin/ }).waitFor();
  assert.equal(await page.getByRole('button', { name: 'Resume previous encounter' }).count(), 1, 'Ordinary welcome retains its existing recovery action');
  const beforeRecovery = recoveries;
  await page.goto(base + '/?presentation=1#/encounter?case=' + audioRequests[0].caseId);
  await page.getByRole('button', { name: /Tap to begin/ }).waitFor();
  assert.equal(recoveries, beforeRecovery); assert.equal(audioRequests.length, beforeRefresh);
  assert.equal(await page.getByRole('button', { name: 'Resume previous encounter' }).count(), 0);
  assert.equal(await page.evaluate(() => sessionStorage.getItem('medsim:recovery:guest:startup-audio-test')), checkpoint);
  await page.getByRole('button', { name: /Tap to begin/ }).click(); await screen(page, 'gpRoom');
  await page.getByRole('button', { name: 'Resume previous encounter', exact: true }).click(); await screen(page, 'encounter');
  await page.getByRole('button', { name: 'Examine patient', exact: true }).waitFor();
  assert.equal(audioRequests.length, beforeRefresh, 'Explicit recovery also avoids replaying old speech');
  await chat(page); await block(page); await ask(page);
  await page.getByText('Audio: preparing', { exact: true }).last().waitFor();
  await page.getByTitle('Close (Esc)').click(); await page.getByTitle('Back to start').click();
  await screen(page, 'splash'); starts = await page.evaluate(() => window.__audio.starts);
  await unblock(page); await page.keyboard.press('Enter'); await page.waitForTimeout(300);
  assert.equal(await page.evaluate(() => window.__audio.starts), starts, 'Exit cancels pending speech');
  assert.deepEqual(f.errors, []); await close(context);
  console.log('PASS normal refresh recovery, saved-guest presentation entry, checkpoint preservation and exit cleanup');

  const a = await fixture({ guest: false, muted: true });
  await a.page.goto(base + '/#/auth');
  const session = await (await a.context.request.get(offlineBase + '/api/auth/session')).json();
  const registered = await a.context.request.post(offlineBase + '/api/auth/register', {
    headers: { Origin: offlineBase, 'x-csrf-token': session.csrfToken },
    data: { display_name: 'Startup test', email: `startup-${Date.now()}@example.com`, password: randomBytes(18).toString('hex'), terms_accepted: true, remember: true },
  });
  assert.equal(registered.status(), 201);
  await a.page.reload(); await screen(a.page, 'gpRoom');
  await a.page.getByText('Accept the next patient', { exact: true }).click(); await speechStarted(a.page, 0);
  const cookies = await a.context.cookies();
  await a.page.goto(base + '/?presentation=1#/debrief');
  await a.page.getByRole('button', { name: /Tap to begin/ }).waitFor();
  assert.equal(await a.page.evaluate(() => window.__audio.music[0].paused), true);
  assert.equal((await a.context.cookies()).find((c) => c.name === 'medsim_session').value, cookies.find((c) => c.name === 'medsim_session').value);
  await a.page.getByRole('button', { name: /Tap to begin/ }).click(); await screen(a.page, 'gpRoom');
  assert.equal(await a.page.evaluate(() => window.__audio.music[0].paused), true, 'Saved music mute survives launch and gestures');
  assert.deepEqual(a.errors, []); await close(a.context);
  console.log('PASS saved account/debrief presentation entry, session cookie and saved music mute preserved');
} finally { await browser.close(); }
