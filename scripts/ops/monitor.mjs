import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import tls from 'node:tls';
import { defaultCommandRunner } from '../blue-green/lib/command-runner.mjs';
import { REDIS_ACTIVE_SLOT_KEY, getRedisKey } from '../blue-green/lib/redis-state.mjs';
import { slotContainers } from '../blue-green/lib/slots.mjs';
import { backupDirectory } from './backup.mjs';
import { query, requireEnv } from './lib/postgres.mjs';

export const LIMITS = { errorRate: 0.01, minimumRequests: 50, p95LatencyMs: 1000, backupHours: 26, freeDiskPercent: 10, certificateDays: 14, queueMinutes: 10 };

/** Ölçümleri sorun listesine çevirir. Okunamayan ölçüm de sorundur: izleme sessizce kör kalmaz. */
export function findProblems(m, limits = LIMITS) {
  const problems = [];
  const add = (id, condition, text) => { if (condition) problems.push({ id, text }); };
  add('slot', !m.slot, 'Etkin yuva Redis\'ten okunamadı.');
  add('containers', m.stopped?.length > 0, `Çalışmayan veya sağlıksız konteyner: ${m.stopped?.join(', ')}`);
  for (const [name, status] of Object.entries(m.sites ?? {})) add(`site-${name}`, status !== 200, `${name} yanıt vermiyor (${status}).`);
  add('requests', !m.requests, 'İstek ölçümleri okunamadı.');
  if (m.requests?.requests >= limits.minimumRequests) {
    add('errors', m.requests.errorRate > limits.errorRate, `Sunucu hatası oranı %${(m.requests.errorRate * 100).toFixed(1)} (${m.requests.serverErrors}/${m.requests.requests}).`);
    add('latency', m.requests.p95LatencyMs > limits.p95LatencyMs, `Yanıt süresi p95 ${m.requests.p95LatencyMs} ms.`);
  }
  add('queue', m.stuckMessages === null || m.stuckMessages > 0, m.stuckMessages === null ? 'Bildirim kuyrukları okunamadı.' : `${m.stuckMessages} bildirim ${limits.queueMinutes} dakikadır bekliyor veya gönderilemedi.`);
  add('backup', m.backupAgeHours === null || m.backupAgeHours > limits.backupHours, m.backupAgeHours === null ? 'Hiç sınanmış yedek yok.' : `Son yedek ${Math.round(m.backupAgeHours)} saat önce alındı.`);
  add('disk', m.freeDiskPercent < limits.freeDiskPercent, `Diskte yalnızca %${Math.round(m.freeDiskPercent)} boş yer var.`);
  add('certificate', m.certificateDays === null || m.certificateDays < limits.certificateDays, m.certificateDays === null ? 'HTTPS sertifikası okunamadı.' : `HTTPS sertifikasının bitmesine ${Math.floor(m.certificateDays)} gün kaldı; kendiliğinden yenilenmemiş.`);
  return problems;
}

/** Yalnızca değişeni bildirir: yeni sorunlar ve düzelenler. Süren sorun her çalışmada yeniden gönderilmez. */
export function describeChange(previousIds, problems) {
  const current = new Set(problems.map((p) => p.id));
  const fresh = problems.filter((p) => !previousIds.includes(p.id));
  const solved = previousIds.filter((id) => !current.has(id));
  return [...fresh.map((p) => `SORUN: ${p.text}`), ...solved.map((id) => `DÜZELDİ: ${id}`)];
}

function get(port, host, route) {
  return new Promise((resolve) => {
    const req = http.get({ host: '127.0.0.1', port, path: route, timeout: 5000, headers: host ? { Host: host } : {} }, (res) => {
      let text = '';
      res.on('data', (chunk) => { text += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, text }));
    });
    req.on('error', () => resolve({ status: 0, text: '' }));
    req.on('timeout', () => req.destroy());
  });
}

const certificateDays = (host, port) => new Promise((resolve) => {
  const socket = tls.connect({ host: '127.0.0.1', port, servername: host, rejectUnauthorized: false, timeout: 5000 }, () => {
    const { valid_to: end } = socket.getPeerCertificate();
    socket.end();
    resolve(end ? (new Date(end) - Date.now()) / 86_400_000 : null);
  });
  socket.on('error', () => resolve(null));
  socket.on('timeout', () => { socket.destroy(); resolve(null); });
});

async function measure(runner) {
  const { BASE_DOMAIN: domain, POSTGRES_USER: user, POSTGRES_DB: database } = requireEnv('BASE_DOMAIN', 'POSTGRES_USER', 'POSTGRES_DB');
  const active = await getRedisKey(REDIS_ACTIVE_SLOT_KEY, { required: true });
  const slot = active.success && ['blue', 'green'].includes(active.value) ? active.value : null;

  const stopped = [];
  for (const container of [...(slot ? slotContainers(slot) : []), 'restaurant-order-postgres', 'restaurant-order-redis', 'restaurant-order-ingress', 'restaurant-order-edge']) {
    const state = await runner.run('docker', ['inspect', '--format', '{{.State.Status}}|{{if .State.Health}}{{.State.Health.Status}}{{else}}healthy{{end}}', container]);
    if (state.stdout?.trim() !== 'running|healthy') stopped.push(container);
  }

  const ingress = process.env.INGRESS_HTTP_PORT || 8080;
  const sites = { 'api (veritabanı ve Redis dahil)': (await get(ingress, `api.${domain}`, '/health/ready')).status };
  for (const name of ['order', 'ops', 'admin', 'platform']) sites[name] = (await get(ingress, `${name}.${domain}`, '/')).status;

  const apiPort = slot === 'blue' ? (process.env.API_PORT_BLUE || 5001) : (process.env.API_PORT_GREEN || 5002);
  const metrics = slot ? await get(apiPort, null, '/health/metrics?windowSeconds=300') : { status: 0 };

  let stuckMessages = null;
  try {
    stuckMessages = Number(await query(user, database, `
      SELECT (SELECT count(*) FROM iam.identity_notifications_outbox WHERE delivered_at_utc IS NULL AND created_at_utc BETWEEN now() - interval '24 hours' AND now() - interval '${LIMITS.queueMinutes} minutes')
           + (SELECT count(*) FROM tenancy.operational_outbox WHERE dispatched_at IS NULL AND created_at BETWEEN now() - interval '24 hours' AND now() - interval '${LIMITS.queueMinutes} minutes');`));
  } catch { /* null: okunamadı */ }

  const directory = backupDirectory();
  const dumps = fs.existsSync(directory) ? fs.readdirSync(directory).filter((file) => file.endsWith('.dump')).map((file) => fs.statSync(path.join(directory, file)).mtimeMs) : [];
  const disk = fs.statfsSync(process.cwd());

  return {
    slot, stopped, sites, stuckMessages,
    requests: metrics.status === 200 ? JSON.parse(metrics.text) : null,
    backupAgeHours: process.env.BACKUP_VERIFIED === 'true' ? 0 : dumps.length ? (Date.now() - Math.max(...dumps)) / 3_600_000 : null,
    freeDiskPercent: disk.bavail / disk.blocks * 100,
    certificateDays: await certificateDays(`order.${domain}`, process.env.EDGE_HTTPS_PORT || 443),
  };
}

/**
 * Tek ölçüm yapar ve biter; cron her dakika çalıştırır. Sorun varsa çıkış kodu 1'dir.
 *   node --env-file=.env.production scripts/ops/monitor.mjs
 */
export async function runMonitor({ runner = defaultCommandRunner, stateFile = process.env.MONITOR_STATE_FILE || path.resolve('.production', 'monitor-state.json'), send } = {}) {
  const problems = findProblems(await measure(runner));
  const previous = fs.existsSync(stateFile) ? JSON.parse(fs.readFileSync(stateFile, 'utf8')) : [];
  const changes = describeChange(previous, problems);

  for (const problem of problems) console.error(`SORUN: ${problem.text}`);
  if (problems.length === 0) console.log('Her şey yolunda.');

  const webhook = process.env.ALERT_WEBHOOK_URL;
  let delivered = true;
  if (changes.length > 0 && (send || webhook)) {
    const body = JSON.stringify({ text: `[${process.env.BASE_DOMAIN}] ${changes.join('\n')}` });
    const post = send || ((payload) => fetch(webhook, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: payload, signal: AbortSignal.timeout(10_000) }).then((r) => r.ok, () => false));
    delivered = await post(body);
    if (!delivered) console.error('Bildirim gönderilemedi; bir sonraki çalışmada yeniden denenecek.');
  }
  // Gönderilemeyen bildirim kaydedilmez, böylece kaybolmaz.
  if (delivered) {
    fs.mkdirSync(path.dirname(stateFile), { recursive: true });
    fs.writeFileSync(stateFile, JSON.stringify(problems.map((p) => p.id)));
  }
  return { success: problems.length === 0, problems, changes };
}

if (process.argv[1] && process.argv[1].endsWith('monitor.mjs')) {
  try {
    const result = await runMonitor();
    if (!result.success) process.exit(1);
  } catch (err) {
    console.error(`İzleme çalışamadı: ${err.message}`);
    process.exit(1);
  }
}
