# Presentation startup and local audio

Start the ordinary local backend and frontend from the repository root in two
PowerShell terminals:

```powershell
.\backend\.venv\Scripts\python.exe backend/server.py
```

```powershell
npm.cmd run dev
```

Open **http://localhost:5173/?presentation=1** for the defense. If using the
existing Windows pilot launcher instead, open
**http://localhost:8788/?presentation=1** after it starts. Keep audio enabled in
the existing runtime configuration; the pilot's `-TextOnly` option disables it.
No launcher or deployment configuration changes are required.

The `presentation=1` query is a one-shot entry: it replaces any old fragment
route with the existing welcome screen and waits for **Tap to begin**, Enter,
or Space. An existing account or guest identity remains available afterward.
It does not load an old encounter/debrief, delete recovery checkpoints, clear
saved history, or log out. After beginning, the existing explicit **Resume
previous encounter** action remains available. Bookmark the full presentation
URL to start another presentation. The flag is removed from the current URL so
refreshing a subsequently opened encounter retains normal recovery behavior.

Unmuted music attempts playback at startup and retries on ordinary click,
pointer release, or keyboard interaction when autoplay is blocked. Music pauses
and becomes completely silent during patient playback; it resumes only after
all reported foreground sources stop/end and only if music is unmuted. The
music toggle, saved mute preference, asset, and visual design are unchanged.

Consultation acceptance already creates/resumes the shared Web Audio context
inside its user gesture. Subsequent interactions also unlock it while synthesis
is pending, including after recovery. Greetings and completed replies continue synthesizing
automatically, independently of visible text. A decoded clip waiting for browser
permission stays queued until an interaction enables playback. **Enable audio**
also releases it without a separate Replay or synthesis request. Skip cancels
that pending playback; explicit replay can reuse the decoded clip. Leaving or
changing encounters disposes pending/playing audio. Recovery restores text
without automatically synthesizing or replaying old replies. New profiles use
the existing intended patient volume of 0.85; an explicitly saved zero or mute
remains respected. The Vercel guest build remains text-only.

Initialization waits one microtask before committing a greeting, so React's
development Strict Mode cleanup can cancel its temporary instance before that
instance records text and suppresses automatic speech on the live remount.

## Repeatable checks

```powershell
npm.cmd test
npm.cmd run verify
npm.cmd run build
npm.cmd run build:demo
.\backend\.venv\Scripts\python.exe backend/tts_benchmark.py
```

For isolated Chromium acceptance, start the existing disposable offline server
after building `dist` (requires unused local pilot/backend ports):

```powershell
.\backend\.venv\Scripts\python.exe backend/pilot_acceptance.py --serve-offline dist --output backend/data/startup-audio-offline.json
# In another terminal, with Playwright available:
node scripts/browser/startup-audio.mjs
```

The browser script accepts `MEDSIM_PLAYWRIGHT_MODULE` and
`MEDSIM_TEST_CHROMIUM` for an existing external Playwright/Chromium installation.
It uses temporary accounts/database, isolated browser contexts, scripted
backend replies, and a mocked tone WAV decoded/played by real Web Audio. It
injects music autoplay rejection and Web Audio resume blocking deterministically;
this installed Chromium otherwise allowed autoplay during automation. It
does not validate Kokoro speech quality or physical speaker output. The
separate configured TTS benchmark validates real synthesis and WAV duration,
but does not play audio. Real browser/speaker acceptance with Kokoro remains a
separate check.

For the same checks against Vite/React Strict Mode, leave the disposable server
running, run Vite, and set `MEDSIM_BROWSER_BASE_URL=http://localhost:5173` and
`MEDSIM_BROWSER_OFFLINE_BASE=http://localhost:8788` for the browser script. The
script forwards only its isolated context's API/dialogue traffic to the
disposable server; it does not change application proxy settings.

## Verification on 16 December 2026

- 203 Node tests, the four verification checks, scoped ESLint, TypeScript via
  both builds, ordinary `dist` and separate text-only `dist-demo` builds passed.
- Isolated Chromium acceptance passed against production and Vite/Strict Mode:
  saved account/guest presentation entry, old routes, retained cookies/checkpoints,
  refresh recovery without old speech, greeting/reply playback, injected playback
  blocks without resynthesis, manual music mute, full speech/music exclusion,
  stop/end resumption, decoded replay, skip cancellation, and exit cleanup.
  Overlapping foreground-source exclusion also passed the controller tests.
- Configured local Kokoro synthesis passed on CPU: 160.418 seconds cold model
  load, 3.712 seconds synthesis, valid WAV duration 3.125 seconds. This benchmark
  did not play audio; browser acceptance used the mocked tone WAV.
- Remaining: real Kokoro playback through the browser and physical speakers,
  naturally blocked autoplay outside automation, and other browser/device checks.
  The builds retained Vite's existing large-chunk warning.
