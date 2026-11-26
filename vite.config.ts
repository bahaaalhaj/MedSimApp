import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const PROXY = {
  // Local patient SSE proxy; model configuration remains server-side.
  // The `/agent/sessions/:id/stream` endpoint is SSE; Vite's proxy
  // handles that correctly as long as we disable buffering on the
  // server side (see backend/server.py). The trailing slash preserves
  // the route prefix used by the patient dialogue endpoint.
  '^/agent/': {
    target: 'http://127.0.0.1:8787',
    changeOrigin: true,
  },
  // Local patient text-to-speech.
  '^/tts/': {
    target: 'http://127.0.0.1:8787',
    changeOrigin: true,
  },
  '^/api/': {
    target: 'http://127.0.0.1:8787',
    changeOrigin: true,
  },
};

export default defineConfig({
  plugins: [react()],
  publicDir: process.env.VITE_MEDSIM_DEPLOYMENT_MODE === 'vercel-guest-demo' ? false : 'public',
  server: {
    port: 5173,
    open: true,
    proxy: PROXY,
    fs: { deny: ['**/backend/**', '**/docs/generated/private-images/**', '**/docs/generated/medsim-medical-cases-review.*', '**/clinical-assets/**', '**/docs/development/imaging/**', '**/src/clinical/review-corrections.json', '**/src/clinical/image-assets.json', '**/docs/development/content-completion/**', '**/src/clinical/content-*.json', '**/docs/development/student-feedback/**', '**/docs/generated/*.server.json', '**/docs/development/patient-memory*', '**/docs/development/patient-correction*', '**/docs/development/history-draft*', '**/docs/development/observed-dialogue*', '**/docs/development/patient-interpretation*', '**/src/clinical/history-drafts.json', '**/.env*'] },
  },
  preview: {
    port: 5173,
    proxy: PROXY,
  },
});
