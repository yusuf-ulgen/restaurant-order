/**
 * E2E için yerel iyzico karşılığı. Belgelenen uçları, imzaları ve ödeme sayfasını taklit eder; kart bilgisi almaz.
 * Yalnızca Development ortamındaki IYZICO_TEST_BASE_URL ile kullanılır.
 */
import { createHmac, randomUUID } from 'node:crypto';
import http from 'node:http';

const PORT = Number(process.env.FAKE_IYZICO_PORT ?? 5090);
const API_KEY = 'sandbox-e2e-api-key';
const SECRET_KEY = 'sandbox-e2e-secret-key';
const payments = new Map();

const sign = (...values) => createHmac('sha256', SECRET_KEY).update(values.join(':')).digest('hex');
const trim = (price) => String(Number(price));

function isAuthorized(request, path, body) {
  const decoded = Buffer.from((request.headers.authorization ?? '').replace('IYZWSv2 ', ''), 'base64').toString('utf8');
  const parts = Object.fromEntries(decoded.split('&').map((p) => [p.slice(0, p.indexOf(':')), p.slice(p.indexOf(':') + 1)]));
  return parts.apiKey === API_KEY && parts.signature === createHmac('sha256', SECRET_KEY).update(parts.randomKey + path + body).digest('hex');
}

const byPaymentId = (id) => [...payments.values()].find((p) => p.paymentId === id);

const routes = {
  '/payment/bin/check': () => ({ status: 'success' }),
  '/payment/iyzipos/checkoutform/initialize/auth/ecom': (body) => {
    const token = randomUUID();
    payments.set(token, { token, request: body, paymentId: String(10_000_000 + payments.size), status: null, refunds: [], cancels: [] });
    return { status: 'success', conversationId: body.conversationId, token, paymentPageUrl: `http://127.0.0.1:${PORT}/page?token=${token}`, signature: sign(body.conversationId, token) };
  },
  '/payment/iyzipos/checkoutform/auth/ecom/detail': ({ token }) => {
    const p = payments.get(token);
    if (!p?.status) return { status: 'failure', errorCode: '5115' };
    if (p.status === 'FAILURE') return { status: 'failure', paymentStatus: 'FAILURE', errorCode: '10051' };
    const { conversationId: id, currency, price } = p.request;
    return {
      status: 'success', paymentStatus: 'SUCCESS', paymentId: p.paymentId, currency, basketId: id, conversationId: id, paidPrice: Number(price), price: Number(price), token,
      fraudStatus: 1, itemTransactions: [{ paymentTransactionId: `tx-${p.paymentId}` }], signature: sign('SUCCESS', p.paymentId, currency, id, id, trim(price), trim(price), token),
    };
  },
  '/payment/cancel': ({ paymentId, conversationId }) => {
    byPaymentId(paymentId).cancels.push(conversationId);
    return { status: 'success' };
  },
  '/payment/refund': ({ paymentTransactionId, conversationId, price }) => {
    byPaymentId(paymentTransactionId.slice(3)).refunds.push({ conversationId, price });
    return { status: 'success' };
  },
};

const page = (p) => `<!doctype html><html lang="tr"><meta name="viewport" content="width=device-width"><title>Deneme ödeme sayfası</title>
<h1>Deneme ödeme sayfası</h1><p id="price">${Number(p.request.price).toFixed(2)} ${p.request.currency}</p>
<form method="post" action="/page/complete"><input type="hidden" name="token" value="${p.token}">
<button name="status" value="SUCCESS">Kartı onayla</button> <button name="status" value="FAILURE">Kartı reddet</button></form></html>`;

http.createServer(async (request, response) => {
  const url = new URL(request.url, `http://127.0.0.1:${PORT}`);
  let body = '';
  for await (const chunk of request) body += chunk;
  const html = (content) => response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(content);

  if (url.pathname === '/health') return response.writeHead(200).end('ok');
  if (url.pathname === '/page' && payments.has(url.searchParams.get('token'))) return html(page(payments.get(url.searchParams.get('token'))));
  if (url.pathname === '/page/complete') {
    const form = new URLSearchParams(body);
    const p = payments.get(form.get('token'));
    p.status = form.get('status');
    // iyzico sonucu müşterinin tarayıcısından form olarak gönderir.
    return html(`<!doctype html><form id="f" method="post" action="${p.request.callbackUrl}"><input type="hidden" name="token" value="${p.token}"></form><script>document.getElementById('f').submit()</script>`);
  }

  const route = routes[url.pathname];
  if (!route) return response.writeHead(404).end();
  const answer = isAuthorized(request, url.pathname, body) ? route(JSON.parse(body)) : { status: 'failure', errorCode: '1001' };
  return response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(answer));
}).listen(PORT, '127.0.0.1');
