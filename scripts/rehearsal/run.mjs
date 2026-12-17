import crypto from 'node:crypto';
import fs from 'node:fs';
import https from 'node:https';
import path from 'node:path';
import { spawn } from 'node:child_process';

import { buildProductionEnv } from '../ops/init-env.mjs';
import { SLOT_SERVICES, slotContainers } from '../blue-green/lib/slots.mjs';
import { createClient } from './client.mjs';
import { openTable, orderBody, placeOrder, setUpRestaurant } from './scenario.mjs';
import { runOrderBurst, runReconnectStorm, runServiceLoad, summarize } from './load.mjs';

/**
 * Üretim provası. Boş bir sunucudaki adımları, üretimde kullanılacak betiklerle baştan sona çalıştırır:
 * imajlar → ilk kurulum → işletme açma ve e-posta → trafik altında yeni sürüm → geri alma → yedekten dönüş → yük.
 *
 *   node scripts/rehearsal/run.mjs [--skip-build] [--load-seconds 60] [--branches 5] [--tables 40] [--keep]
 *
 * Kendi portlarını ve `.rehearsal/` klasörünü kullanır. Bu makinede gerçek bir kurulum varsa çalışmayı reddeder.
 */
const args = process.argv.slice(2);
const option = (name, fallback) => (args.includes(name) ? Number(args[args.indexOf(name) + 1]) : fallback);
const DIRECTORY = path.resolve('.rehearsal');
const DOMAIN = 'prova.test';
const REGISTRY = 'restaurant-order-rehearsal-registry';
const MAIL = 'restaurant-order-rehearsal-mail';
const PROJECTS = ['restaurant-order-blue', 'restaurant-order-green', 'restaurant-order-ingress', 'restaurant-order-data'];
const VOLUMES = ['restaurant_order_postgres_data', 'restaurant_order_redis_data', 'restaurant_order_caddy_data', 'restaurant_order_caddy_config'];
const NETWORKS = ['restaurant_order_ingress', 'restaurant_order_data', 'restaurant_order_redis_host'];
const PORTS = { edge: 18443, edgeHttp: 18080, ingress: 18088, redis: 16379, blue: 15001, green: 15002, registry: 15055 };
const SUPER_ADMIN = { email: 'platform@example.test', password: crypto.randomBytes(18).toString('base64url') };

const results = [];
let env = {};

function run(command, commandArgs, { input, quiet = true, allowFailure = false } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, commandArgs, { env: { ...process.env, ...env }, stdio: ['pipe', 'pipe', 'pipe'] });
    let output = '';
    const collect = (chunk) => { output += chunk; if (!quiet) process.stdout.write(chunk); };
    child.stdout.on('data', collect);
    child.stderr.on('data', collect);
    child.on('error', reject);
    child.on('close', (code) => (code === 0 || allowFailure ? resolve({ code, output }) : reject(new Error(`${command} ${commandArgs.slice(0, 6).join(' ')} (${code}):\n${output.slice(-4000)}`))));
    child.stdin.on('error', () => {});
    child.stdin.end(input ?? '');
  });
}

const script = (file, ...rest) => run(process.execPath, [file, ...rest], { quiet: false });
const docker = (...rest) => run('docker', rest);
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function stage(name, action) {
  const started = Date.now();
  console.log(`\n=== ${name} ===`);
  const detail = await action();
  results.push({ name, seconds: Math.round((Date.now() - started) / 1000), detail });
  console.log(`=== ${name}: TAMAM${detail ? ` — ${detail}` : ''} ===`);
}

function check(condition, message) {
  if (!condition) throw new Error(`PROVA BAŞARISIZ: ${message}`);
}

async function refuseRealInstallation() {
  // `--keep` ile bırakılmış prova kendi izini taşır; yalnızca o temizlenip yeniden başlatılabilir.
  if (fs.existsSync(path.join(DIRECTORY, 'rehearsal-marker'))) return;
  const containers = (await docker('ps', '-a', '--format', '{{.Names}}')).output.split('\n').filter((name) => slotContainers('blue').concat(slotContainers('green'), 'restaurant-order-postgres').includes(name.trim()));
  const volumes = (await docker('volume', 'ls', '-q')).output.split('\n').filter((name) => VOLUMES.includes(name.trim()));
  if (containers.length + volumes.length > 0) throw new Error(`Bu makinede bir kurulum var (${[...containers, ...volumes].join(', ')}). Prova, veriyi silmemek için çalışmaz.`);
}

async function buildImages() {
  await docker('run', '-d', '--name', REGISTRY, '-p', `127.0.0.1:${PORTS.registry}:5000`, 'registry:2');
  const manifest = { version: '0.0.0-rehearsal', releaseId: 'rehearsal', images: {} };
  for (const service of SLOT_SERVICES) {
    const repository = `127.0.0.1:${PORTS.registry}/${service}`;
    const local = `restaurant-order-rehearsal-${service}`;
    if (!args.includes('--skip-build')) {
      const web = service.endsWith('-web');
      await docker('build', '-q', '-f', `deploy/docker/Dockerfile.${web ? 'web' : service}`, ...(web ? ['--build-arg', `APP_NAME=${service}`] : []), '-t', local, '.');
    }
    if (service === 'api') {
      // Yalnızca provanın posta sunucusuna güvenmek için; uygulama üretim imajının aynısıdır.
      await run('docker', ['build', '-q', '-t', `${repository}:rehearsal`, '-f', '-', DIRECTORY], {
        input: `FROM ${local}\nUSER root\nCOPY mail.crt /tmp/mail.crt\nRUN cat /tmp/mail.crt >> /etc/ssl/certs/ca-certificates.crt\nUSER appuser\n`,
      });
    } else await docker('tag', local, `${repository}:rehearsal`);
    const pushed = await docker('push', `${repository}:rehearsal`);
    manifest.images[service] = { repository, tag: 'rehearsal', digest: pushed.output.match(/digest: (sha256:[a-f0-9]{64})/)[1] };
  }
  fs.writeFileSync(path.join(DIRECTORY, 'release-manifest.json'), JSON.stringify(manifest, null, 2));
}

async function prepare() {
  await cleanUp();
  fs.mkdirSync(DIRECTORY, { recursive: true });
  fs.writeFileSync(path.join(DIRECTORY, 'rehearsal-marker'), '');
  const smtpPassword = crypto.randomBytes(16).toString('hex');
  const content = buildProductionEnv({ domain: DOMAIN, acmeEmail: 'ops@example.test', superAdmin: SUPER_ADMIN.email });
  for (const line of content.split('\n')) if (/^[A-Z]/.test(line)) env[line.slice(0, line.indexOf('='))] = line.slice(line.indexOf('=') + 1);
  Object.assign(env, {
    SMTP_HOST: MAIL, SMTP_USERNAME: 'rehearsal', SMTP_PASSWORD: smtpPassword, SMTP_FROM: `noreply@${DOMAIN}`,
    PLATFORM_ALLOWED_IPS: '0.0.0.0/0 ::/0', CADDY_GLOBAL_OPTIONS: 'local_certs',
    EDGE_HTTP_PORT: PORTS.edgeHttp, EDGE_HTTPS_PORT: PORTS.edge, INGRESS_HTTP_PORT: PORTS.ingress, REDIS_HOST_PORT: PORTS.redis,
    DEPLOY_REDIS_URL: `127.0.0.1:${PORTS.redis},password=${env.REDIS_PASSWORD}`, API_PORT_BLUE: PORTS.blue, API_PORT_GREEN: PORTS.green,
    NGINX_CONF_DIR: path.join(DIRECTORY, 'nginx'), BACKUP_DIR: path.join(DIRECTORY, 'backups'), OBSERVE_SECONDS: '10',
    RELEASE_MANIFEST: path.join(DIRECTORY, 'release-manifest.json'), DEPLOYMENT_JOURNAL_FILE: path.join(DIRECTORY, 'journal.jsonl'), DEPLOYMENT_STATE_FILE: path.join(DIRECTORY, 'state.json'), MONITOR_STATE_FILE: path.join(DIRECTORY, 'monitor.json'),
  });
  fs.writeFileSync(path.join(DIRECTORY, 'openssl.cnf'), `[req]\ndistinguished_name=dn\nx509_extensions=ext\nprompt=no\n[dn]\nCN=${MAIL}\n[ext]\nsubjectAltName=DNS:${MAIL}\nbasicConstraints=critical,CA:TRUE\n`);
  await run('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-config', path.join(DIRECTORY, 'openssl.cnf'), '-keyout', path.join(DIRECTORY, 'mail.key'), '-out', path.join(DIRECTORY, 'mail.crt')]);
  fs.copyFileSync('scripts/rehearsal/mail-sink.mjs', path.join(DIRECTORY, 'mail-sink.mjs'));
  fs.chmodSync(path.join(DIRECTORY, 'mail.key'), 0o644);
}

async function cleanUp() {
  for (const color of ['blue', 'green']) await run('docker', ['rm', '-f', ...slotContainers(color)], { allowFailure: true });
  await run('docker', ['rm', '-f', 'restaurant-order-ingress', 'restaurant-order-edge', 'restaurant-order-postgres', 'restaurant-order-redis', MAIL, REGISTRY], { allowFailure: true });
  for (const network of NETWORKS) await run('docker', ['network', 'rm', network], { allowFailure: true });
  for (const volume of VOLUMES) await run('docker', ['volume', 'rm', volume], { allowFailure: true });
  fs.rmSync(DIRECTORY, { recursive: true, force: true });
}

async function waitForMail(recipient) {
  for (let i = 0; i < 60; i++) {
    const { output } = await docker('logs', MAIL);
    for (const line of output.split('\n').filter((l) => l.startsWith('{"mail"'))) {
      const { mail } = JSON.parse(line);
      if (mail.includes(recipient)) return Buffer.from(mail.split('\n\n').slice(1).join('').replace(/\s/g, ''), 'base64').toString('utf8');
    }
    await wait(1000);
  }
  throw new Error(`No mail arrived for ${recipient}.`);
}

/** Yayın sürerken kesintisiz istek gönderir; tek bir başarısız yanıt provayı bozar. */
function keepTrafficFlowing(connect, restaurant) {
  let running = true;
  const samples = [];
  const failures = new Map();
  const venue = restaurant.venues[0];
  const loops = venue.tables.map(async (table) => {
    const { guest } = await openTable(connect('order'), table);
    const menu = await guest.get(`/api/v1/catalog/branches/${venue.branchId}/runtime-menu`);
    for (let i = 0; running; i++) {
      const kind = i % 4;
      const response = kind === 0 ? await placeOrder(guest, orderBody([venue.items[i % venue.items.length]], menu.pricingPolicyFingerprint))
        : kind === 1 ? await guest.send('GET', '/')
          : kind === 2 ? await guest.send('GET', '/api/v1/customer/bill')
            : await restaurant.admin.send('GET', `/api/v1/floor/branches/${venue.branchId}/status`);
      const failed = response.status !== (kind === 0 ? 201 : 200);
      samples.push({ ms: response.ms, failed });
      if (failed) { const key = `${kind} ${response.status} ${response.error ?? response.text.slice(0, 120)}`; failures.set(key, (failures.get(key) ?? 0) + 1); }
      await wait(100);
    }
  });
  return async () => { running = false; await Promise.all(loops); return { ...summarize(samples), failures: Object.fromEntries(failures) }; };
}

async function main() {
  let ca;
  let restaurant;
  const agent = new https.Agent({ keepAlive: true, maxSockets: 50 });
  const connect = (name) => ({ host: `${name}.${DOMAIN}`, port: PORTS.edge, ca, agent });
  const direct = (name) => ({ host: `${name}.${DOMAIN}`, port: PORTS.ingress, clientIp: '10.40.0.1' });
  const activeSlot = async () => (await connectStatus()).color;
  const connectStatus = async () => createClient(connect('api')).get('/health/live');

  await stage('İmajlar ve sürüm bildirimi', async () => { await prepare(); await buildImages(); });

  await stage('Boş sunucuya ilk kurulum', async () => {
    await script('scripts/ops/bootstrap.mjs', '--execute');
    check((await run(process.execPath, ['scripts/ops/bootstrap.mjs', '--execute'], { allowFailure: true })).output.includes('Sistem zaten kurulu'), 'İkinci kurulum reddedilmedi.');
    await docker('run', '-d', '--name', MAIL, '--network', 'restaurant_order_ingress', '-v', `${DIRECTORY}:/sink:ro`, 'node:22-alpine', 'node', '/sink/mail-sink.mjs');
    for (let i = 0; !ca && i < 30; i++) {
      const root = await run('docker', ['exec', 'restaurant-order-edge', 'cat', '/data/caddy/pki/authorities/local/root.crt'], { allowFailure: true });
      if (root.code === 0) ca = root.output; else await wait(1000);
    }
    const page = await createClient(connect('order')).send('GET', '/');
    check(page.status === 200 && page.headers['strict-transport-security'] && page.headers['content-security-policy'], `HTTPS sayfası veya güvenlik başlıkları eksik (${page.status} ${page.error ?? ''}).`);
    const metrics = await createClient(connect('api')).send('GET', '/health/metrics');
    check(metrics.status === 404, 'İstek sayıları dışarıdan okunabiliyor.');
  });

  await stage('İşletme açma, davet e-postası ve ilk sipariş', async () => {
    const provision = await run('docker', ['exec', '-i', 'restaurant-order-api-blue', 'dotnet', 'RestaurantOrder.Api.dll', 'provision-super-admin', SUPER_ADMIN.email], { input: `${SUPER_ADMIN.password}\n` });
    check(provision.output.includes('hesabı açıldı'), 'Süper Admin hesabı açılamadı.');
    restaurant = await setUpRestaurant({ connect, superAdmin: SUPER_ADMIN, waitForMail, tablesPerBranch: 10 });
    const { guest } = await openTable(connect('order'), restaurant.venues[0].tables[0]);
    const menu = await guest.get(`/api/v1/catalog/branches/${restaurant.venues[0].branchId}/runtime-menu`);
    const order = await placeOrder(guest, orderBody([restaurant.venues[0].items[0]], menu.pricingPolicyFingerprint));
    check(order.status === 201, `Sipariş ${order.status}: ${order.text}`);
  });

  await stage('Uzun oturum ve platform adresi', async () => {
    const { entry } = await openTable(connect('order'), restaurant.venues[0].tables[0]);
    const hours = (Date.parse(entry.accessTokenExpiresAt) - Date.now()) / 3_600_000;
    check(hours > 3, `Müşteri oturumu ${hours.toFixed(1)} saatte bitiyor; bir yemeği kapsamaz.`);

    // Personelin erişimi dakikalar içinde dolar; yenileme aynı oturumla sürer.
    restaurant.admin.expireAccess();
    check((await restaurant.admin.send('GET', '/api/v1/auth/me')).status === 401, 'Süresi dolan erişim kabul edildi.');
    await restaurant.admin.post('/api/v1/auth/refresh');
    check((await restaurant.admin.send('GET', '/api/v1/auth/me')).status === 200, 'Yenilenen oturum çalışmıyor.');

    // Süper Admin, parolası doğru olsa da yalnızca kendi adresinden girer.
    for (const name of ['order', 'ops', 'admin', 'api']) {
      const outsider = createClient(connect(name));
      check((await outsider.send('POST', '/api/v1/auth/login', { body: SUPER_ADMIN })).status === 401, `Süper Admin ${name} adresinden girebildi.`);
      check((await outsider.send('GET', '/api/v1/platform/tenants')).status === 404, `Platform uçları ${name} adresinde açık.`);
    }
  });

  await stage('Trafik altında yeni sürüm (blue → green)', async () => {
    const stop = keepTrafficFlowing(connect, restaurant);
    await script('scripts/blue-green/orchestrator.mjs', '--execute', '--confirm-cutover');
    const traffic = await stop();
    check(await activeSlot() === 'green', 'Trafik yeni yuvada değil.');
    check(traffic.failed === 0, `${traffic.failed} istek başarısız: ${JSON.stringify(traffic.failures)}`);
    return `${traffic.requests} istek, 0 hata, p95 ${traffic.p95} ms`;
  });

  await stage('İzleme sorunları görüyor', async () => {
    const monitor = async () => (await run(process.execPath, ['scripts/ops/monitor.mjs'], { allowFailure: true })).output.split('\n').filter((line) => /^(SORUN|İzleme)/.test(line));
    // Provanın yerel sertifikası 12 saatliktir; tek beklenen uyarı budur.
    const healthy = (await monitor()).filter((line) => !line.includes('HTTPS sertifikası'));
    check(healthy.length === 0, `Sağlıklı sistemde uyarı var: ${healthy.join(' ')}`);
    await docker('stop', 'restaurant-order-worker-green');
    const broken = await monitor();
    await docker('start', 'restaurant-order-worker-green');
    check(broken.some((line) => line.includes('restaurant-order-worker-green')), 'Duran worker fark edilmedi.');
  });

  await stage('Durdurulmuş eski yuvaya geri alma', async () => {
    const stop = keepTrafficFlowing(connect, restaurant);
    const started = Date.now();
    await script('scripts/blue-green/rollback.mjs', '--execute', '--confirm-rollback');
    const seconds = Math.round((Date.now() - started) / 1000);
    await wait(3000);
    const traffic = await stop();
    check(await activeSlot() === 'blue', 'Trafik eski yuvaya dönmedi.');
    check(traffic.failed === 0, `${traffic.failed} istek başarısız: ${JSON.stringify(traffic.failures)}`);
    check(seconds < 60, `Geri alma ${seconds} saniye sürdü.`);
    return `${seconds} sn, ${traffic.requests} istek, 0 hata`;
  });

  await stage('Yedek alma ve yedekten dönüş', async () => {
    await script('scripts/ops/backup.mjs', '--execute');
    const bill = async () => (await restaurant.admin.get(`/api/v1/floor/branches/${restaurant.venues[0].branchId}/tables`)).length;
    const before = await bill();
    await run('docker', ['exec', '-i', 'restaurant-order-postgres', 'psql', '-U', env.POSTGRES_USER, '-d', env.POSTGRES_DB, '-v', 'ON_ERROR_STOP=1', '-c', 'TRUNCATE tenancy.tenants CASCADE;']);
    const file = fs.readdirSync(env.BACKUP_DIR).filter((name) => name.endsWith('.dump')).sort().at(-1);
    const writers = ['blue', 'green'].flatMap((color) => [`restaurant-order-api-${color}`, `restaurant-order-worker-${color}`]);
    const started = Date.now();
    await docker('stop', ...writers);
    await script('scripts/ops/restore.mjs', '--file', path.join(env.BACKUP_DIR, file), '--execute', '--confirm-restore');
    await docker('start', 'restaurant-order-api-blue', 'restaurant-order-worker-blue');
    for (let i = 0; i < 60 && (await createClient(connect('api')).send('GET', '/health/ready')).status !== 200; i++) await wait(1000);
    const seconds = Math.round((Date.now() - started) / 1000);
    check(await bill() === before, 'Geri yüklenen veri eksik.');
    const { guest } = await openTable(connect('order'), restaurant.venues[0].tables[1]);
    check((await guest.get('/api/v1/customer/orders')).length > 0, 'Geri yüklenen siparişler görünmüyor.');
    return `hizmet ${seconds} sn sonra geri geldi`;
  });

  const seconds = option('--load-seconds', 60);
  if (seconds > 0) {
    await stage('Yük ölçümü', async () => {
      const venue = await setUpRestaurant({ connect, superAdmin: SUPER_ADMIN, waitForMail, branches: option('--branches', 5), tablesPerBranch: option('--tables', 40) });
      const load = await runServiceLoad({ connect: direct, restaurant: venue, seconds });
      const burst = await runOrderBurst({ connect: direct, restaurant: venue });
      const storm = await runReconnectStorm({ connect: direct, restaurant: venue });
      console.log(JSON.stringify({ load, burst, storm }, null, 2));
      fs.writeFileSync(path.join(DIRECTORY, 'load.json'), JSON.stringify({ load, burst, storm }, null, 2));
      check(load.total.failed === 0, `${load.total.failed} istek başarısız: ${JSON.stringify(load.errors)}`);
      check(burst.together.failed === 0, 'Eş zamanlı siparişlerden biri başarısız.');
      check(storm.ordersDuringStorm.failed + storm.syncs.failed === 0, 'Yeniden bağlanma sırasında istek başarısız oldu.');
      check(load.total.p95 <= option('--max-p95', 1000), `p95 ${load.total.p95} ms.`);
      return `${load.tables} masa, ${load.requestsPerSecond} istek/sn, p95 ${load.total.p95} ms`;
    });
  }

  await stage('Günlüklerde sır ve hata denetimi', async () => {
    const secrets = ['JWT_SECRET', 'PIN_PEPPER_SECRET', 'POSTGRES_PASSWORD', 'APP_RUNTIME_PASSWORD', 'WORKER_RUNTIME_PASSWORD', 'REDIS_PASSWORD', 'NOTIFICATION_ENCRYPTION_KEY', 'SMTP_PASSWORD', 'QR_SIGNING_KEY_K1'];
    for (const container of [...slotContainers('blue'), ...slotContainers('green'), 'restaurant-order-ingress', 'restaurant-order-edge', 'restaurant-order-postgres']) {
      const { output } = await run('docker', ['logs', container], { allowFailure: true });
      for (const name of secrets) check(!output.includes(env[name]), `${container} günlüğünde ${name} var.`);
      check(!output.includes('yonetici-'), `${container} günlüğünde e-posta adresi var.`);
      check(!/Unhandled server error/.test(output), `${container} günlüğünde beklenmeyen hata var:\n${output.split('\n').filter((l) => l.includes('Unhandled')).slice(0, 3).join('\n')}`);
    }
  });

  console.log('\nÜRETİM PROVASI TAMAMLANDI');
  for (const { name, seconds: took, detail } of results) console.log(`- ${name} (${took} sn)${detail ? `: ${detail}` : ''}`);
}

await refuseRealInstallation();
let failed = false;
try {
  await main();
} catch (err) {
  failed = true;
  console.error(`\n${err.message}`);
  for (const container of ['restaurant-order-api-blue', 'restaurant-order-api-green', 'restaurant-order-worker-blue', 'restaurant-order-ingress', 'restaurant-order-edge']) {
    const { output, code } = await run('docker', ['logs', '--tail', '40', container], { allowFailure: true });
    if (code === 0) console.error(`\n--- ${container} ---\n${output}`);
  }
} finally {
  if (!args.includes('--keep')) await cleanUp();
}
process.exit(failed ? 1 : 0);
