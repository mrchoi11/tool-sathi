import './index.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { registerProToolBoxWebMcp } from './utils/webMcp';

// Recover once if an open tab requests an outdated lazy chunk after a deployment
window.addEventListener('vite:preloadError', () => {
  const key = 'ptb_chunk_reload';
  if (!sessionStorage.getItem(key)) {
    sessionStorage.setItem(key, '1');
    window.location.reload();
  }
});

registerProToolBoxWebMcp();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
