import React from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { openPaddleCheckout } from './paddle';
import './styles.css';
import './hb.css';

openPaddleCheckout(
  import.meta.env.VITE_PADDLE_CLIENT_TOKEN as string | undefined,
);

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
