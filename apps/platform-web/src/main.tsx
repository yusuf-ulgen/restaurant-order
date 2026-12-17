import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';
import { enableSessionRefresh } from '@restaurant-order/contracts';

enableSessionRefresh();

async function start() {
  // Yalnızca demo derlemesinde: API'nin yerini tarayıcıdaki örnek veriler alır (docs/runbooks/demo.md).
  if (import.meta.env.VITE_DEMO_MODE === '1') await (await import('@restaurant-order/demo')).startDemo('platform');

  const rootElement = document.getElementById('root');
  if (!rootElement) return;
  ReactDOM.createRoot(rootElement).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>
  );
}

void start();
