import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './styles/global.css';
import './components/examine/image-viewer.css';
import { clearAllConversationStorage } from './voice/conversationStore';
import { AuthProvider } from './auth/AuthProvider';
import { loadCapabilities } from './deploymentCapabilities';

// Each browser load = fresh shift. Old per-case chat history could otherwise
// leak the previous farewell into the next encounter as the "last assistant
// message" subtitle.
clearAllConversationStorage();

const rootEl = document.getElementById('root');
if (!rootEl) throw new Error('#root not found');

void loadCapabilities().then(() => createRoot(rootEl).render(
  <StrictMode>
    <AuthProvider>
      <App />
    </AuthProvider>
  </StrictMode>,
)).catch((error: unknown) => {
  rootEl.textContent = error instanceof Error ? error.message : 'Unable to initialize MedSim. Reload to try again.';
});
