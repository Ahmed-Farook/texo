import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { initNoteStore } from './utils/noteStore';
import 'katex/dist/katex.min.css';
import './index.css';

// Notes load from the device's database before the first screen, so nothing shows empty for a moment
initNoteStore()
  .catch((err) => console.error('Loading notes failed:', err))
  .finally(() => {
    ReactDOM.createRoot(document.getElementById('root')!).render(
      <React.StrictMode>
        <App />
      </React.StrictMode>
    );
  });
