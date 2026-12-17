import { configureBrowserPush } from '@restaurant-order/ui';
import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';
import { enableSessionRefresh } from '@restaurant-order/contracts';

enableSessionRefresh();

configureBrowserPush({
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  vapidKey: import.meta.env.VITE_FIREBASE_VAPID_KEY,
});

async function start() {
  // Yalnızca demo derlemesinde: API'nin yerini tarayıcıdaki örnek veriler alır (docs/runbooks/demo.md).
  if (import.meta.env.VITE_DEMO_MODE === '1') await (await import('@restaurant-order/demo')).startDemo('ops');

  const rootElement = document.getElementById('root');
  if (!rootElement) return;
  ReactDOM.createRoot(rootElement).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>
  );
}

void start();
