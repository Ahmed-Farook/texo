import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { ResetPasswordPage } from './components/Auth/ResetPasswordPage';
import { passwordResetLink } from './lib/supabase';
import { initNoteStore } from './utils/noteStore';
import { startOfflineSupport } from './utils/offline';
import 'katex/dist/katex.min.css';
import './index.css';

startOfflineSupport();

// Notes load from the device's database before the first screen, so nothing shows empty for a moment
initNoteStore()
  .catch((err) => console.error('Loading notes failed:', err))
  .finally(() => {
    ReactDOM.createRoot(document.getElementById('root')!).render(
      <React.StrictMode>
        {passwordResetLink ? <ResetPasswordPage link={passwordResetLink} /> : <App />}
      </React.StrictMode>
    );
  });
