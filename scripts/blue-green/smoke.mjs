import http from 'node:http';
import { parseArgs, logStep } from './lib/common.mjs';
import { defaultCommandRunner } from './lib/command-runner.mjs';

const NIL_ID = '00000000-0000-0000-0000-000000000000';
const WEB_APPS = ['customer-web', 'operations-web', 'admin-web', 'platform-web'];

function request({ method = 'GET', url, headers = {}, body }) {
  return new Promise((resolve) => {
    const payload = body === undefined ? null : JSON.stringify(body);
    const req = http.request(url, {
      method, timeout: 5000,
      headers: { ...(payload ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) } : {}), ...headers },
    }, (res) => {
      res.resume();
      res.on('end', () => resolve({ status: res.statusCode }));
    });
    req.on('error', (err) => resolve({ status: 0, error: err.message }));
    req.on('timeout', () => { req.destroy(); resolve({ status: 0, error: 'Request timed out' }); });
    req.end(payload);
  });
}

/**
 * Canlıya alınmadan önce aday yuvada çalışan denetimler. Hiçbiri veri değiştirmez ve hiçbiri hesap gerektirmez:
 * her istek, ucun ayakta olduğunu ve yetkisiz çağrıyı doğru yanıtla reddettiğini gösterir. Sunucu hatası (5xx),
 * yetkisiz isteğe verilen 200 veya eksik uç (404) yayını durdurur.
 */
const API_CHECKS = [
  { id: 'staff-auth', name: 'PIN ile giriş, tanınmayan terminali reddeder', method: 'POST', path: '/api/v1/auth/pin/login', body: { pin: '0000' }, expect: [400, 401] },
  { id: 'password-auth', name: 'Yönetim oturumu olmadan kimlik bilgisi dönmez', path: '/api/v1/auth/me', expect: [401] },
  { id: 'kds-display', name: 'Mutfak ekranı oturumsuz açılmaz', path: `/api/v1/kds/branches/${NIL_ID}/tickets`, expect: [401] },
  { id: 'printer-queue', name: 'Yazdırma kuyruğu geçersiz köprüyü reddeder', method: 'POST', path: '/api/v1/print-bridge/claim', headers: { Authorization: 'Bearer smoke-check' }, body: {}, expect: [401] },
  { id: 'tenant-boundary', name: 'Uydurma işletme başlığı erişim sağlamaz', path: '/api/v1/restaurant-config/brands', headers: { 'X-Tenant-Id': NIL_ID }, expect: [401] },
  { id: 'platform-boundary', name: 'Süper Admin uçları oturumsuz açılmaz', path: '/api/v1/platform/tenants', platformHost: true, expect: [401] },
  { id: 'platform-host', name: 'Süper Admin uçları başka adresten görünmez', path: '/api/v1/platform/tenants', expect: [404] },
  { id: 'realtime-hub', name: 'Canlı bağlantı oturumsuz kurulmaz', method: 'POST', path: '/hubs/events/negotiate?negotiateVersion=1', expect: [401] },
];

export async function runSmoke(options = {}) {
  const flags = parseArgs(process.argv.slice(2), options);
  const targetColor = (flags.color || 'green').toLowerCase();
  const checks = [...API_CHECKS.map((c) => c.name), ...WEB_APPS.map((app) => `${app} sayfası sunuluyor`)];

  logStep('SMOKE', 'RUNNING', `Running ${checks.length} read-only checks on slot '${targetColor}'...`);

  if (flags.dryRun) {
    for (const name of checks) logStep('SMOKE', 'DRY-RUN', `[SIMULATED] ${name}`);
    logStep('SMOKE', 'PASS', `Dry-run simulated smoke suite passed on slot '${targetColor}'.`);
    return { success: true, dryRun: true, status: 'SIMULATED', checksPassed: checks.length };
  }

  const port = targetColor === 'blue' ? (process.env.API_PORT_BLUE || '5001') : (process.env.API_PORT_GREEN || '5002');
  const baseUrl = flags.targetUrl || `http://127.0.0.1:${port}`;
  const send = options.requestFn || request;
  const runner = options.runner || defaultCommandRunner;
  const failures = [];

  for (const check of API_CHECKS) {
    const host = check.platformHost && process.env.BASE_DOMAIN ? { Host: `platform.${process.env.BASE_DOMAIN}` } : {};
    const response = await send({ ...check, headers: { ...check.headers, ...host }, url: `${baseUrl}${check.path}` });
    if (check.expect.includes(response.status)) logStep('SMOKE', 'PASS', `${check.name} (${response.status})`);
    else failures.push(`${check.id}: expected ${check.expect.join('/')}, got ${response.status}${response.error ? ` (${response.error})` : ''}`);
  }

  for (const app of WEB_APPS) {
    const page = await runner.run('docker', ['exec', `restaurant-order-${app}-${targetColor}`, 'wget', '-qO-', 'http://localhost:8080/']);
    if (page.success && page.stdout.includes('<div id="root"') && page.stdout.includes('/assets/')) logStep('SMOKE', 'PASS', `${app} sayfası sunuluyor`);
    else failures.push(`${app}: the built page is not served`);
  }

  if (failures.length > 0) {
    for (const failure of failures) logStep('SMOKE', 'FAIL', failure);
    return { success: false, error: `Smoke checks failed on slot '${targetColor}': ${failures.join('; ')}`, failures };
  }

  logStep('SMOKE', 'PASS', `All ${checks.length} smoke checks passed on slot '${targetColor}'.`);
  return { success: true, dryRun: false, checksPassed: checks.length };
}

if (process.argv[1] && process.argv[1].endsWith('smoke.mjs')) {
  const result = await runSmoke();
  if (!result.success) process.exit(1);
}
