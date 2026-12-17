import http from 'node:http';
import https from 'node:https';
import crypto from 'node:crypto';

/**
 * Tarayıcı gibi davranan küçük istemci: çerezleri tutar, CSRF başlığını ekler. DNS'e bakmaz; verilen alan adını
 * sunucunun kendisindeki porta gönderir, böylece prova gerçek adlarla ve gerçek sertifika denetimiyle çalışır.
 */
export function createClient({ host, port, ca, clientIp, agent }) {
  const cookies = new Map();
  const transport = ca ? https : http;

  async function send(method, path, { body, headers = {} } = {}) {
    const payload = body === undefined ? undefined : JSON.stringify(body);
    const csrf = cookies.get('restaurant_csrf_token');
    const started = performance.now();
    return new Promise((resolve) => {
      const req = transport.request({
        host: '127.0.0.1', port, method, path, agent, ca, servername: host, timeout: 15000,
        headers: {
          Host: host,
          ...(payload ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) } : {}),
          ...(cookies.size ? { Cookie: [...cookies].map(([name, value]) => `${name}=${value}`).join('; ') } : {}),
          ...(csrf && method !== 'GET' ? { 'X-CSRF-Token': decodeURIComponent(csrf) } : {}),
          ...(clientIp ? { 'X-Forwarded-For': clientIp, 'X-Forwarded-Proto': 'https' } : {}),
          ...headers,
        },
      }, (res) => {
        let text = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => { text += chunk; });
        res.on('end', () => {
          for (const cookie of res.headers['set-cookie'] ?? []) {
            const [pair] = cookie.split(';');
            cookies.set(pair.slice(0, pair.indexOf('=')), pair.slice(pair.indexOf('=') + 1));
          }
          let json = null;
          try { json = JSON.parse(text); } catch { /* HTML veya boş gövde */ }
          resolve({ status: res.statusCode, headers: res.headers, text, json, ms: performance.now() - started });
        });
      });
      req.on('error', (err) => resolve({ status: 0, error: err.code || err.message, text: '', headers: {}, ms: performance.now() - started }));
      req.on('timeout', () => req.destroy(new Error('timeout')));
      req.end(payload);
    });
  }

  async function must(method, path, options) {
    const response = await send(method, path, options);
    if (response.status < 200 || response.status > 299) throw new Error(`${method} ${host}${path} -> ${response.status} ${response.error ?? response.text.slice(0, 300)}`);
    return response.json;
  }

  /** Tarayıcının süresi dolan erişim çerezini silmesi. */
  const expireAccess = () => cookies.delete('restaurant_access_token');

  return { send, must, expireAccess, get: (path, options) => must('GET', path, options), post: (path, body, headers) => must('POST', path, { body, headers }) };
}

export const idempotencyKey = () => crypto.randomUUID();
