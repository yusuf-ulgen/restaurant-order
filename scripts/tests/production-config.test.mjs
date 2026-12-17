import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';

import { FakeCommandRunner } from '../blue-green/lib/common.mjs';
import { toRedisUrl } from '../blue-green/lib/redis-state.mjs';
import { ensureSlotRunning, releaseImageEnv, slotContainers } from '../blue-green/lib/slots.mjs';
import { runSmoke } from '../blue-green/smoke.mjs';
import { runObserve } from '../blue-green/observe.mjs';
import { runApplyMigrations } from '../blue-green/apply-migrations.mjs';
import { buildProductionEnv } from '../ops/init-env.mjs';
import { expiredBackups } from '../ops/backup.mjs';
import { runBootstrap } from '../ops/bootstrap.mjs';
import { runRestore } from '../ops/restore.mjs';
import { describeChange, findProblems } from '../ops/monitor.mjs';
import { publishImages } from '../ops/publish-images.mjs';
import { loadReleaseManifest } from '../blue-green/lib/manifest.mjs';
import { productionTestEnv } from './lib/production-env.mjs';

const testEnv = productionTestEnv();

const compose = (...files) => JSON.parse(execFileSync('docker',
  ['compose', '--env-file', os.devNull === '\\\\.\\nul' ? 'NUL' : os.devNull, ...files.flatMap((file) => ['-f', file]), 'config', '--format', 'json'],
  { env: { ...process.env, ...testEnv }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }));

test('production: both slots pass the same settings and cover every key the API requires at startup', () => {
  const [blue, green] = ['blue', 'green'].map((color) => compose('compose.yml', `compose.prod.${color}.yml`).services);
  const neutral = (service) => ({ ...service.environment, DEPLOYMENT_COLOR: null, ACTIVE_DEPLOYMENT_SLOT: null });
  for (const name of ['api', 'worker']) assert.deepEqual(neutral(blue[name]), neutral(green[name]), name);

  for (const key of ['DATABASE_URL', 'REDIS_URL', 'JWT_SECRET', 'PIN_PEPPER_SECRET', 'CORS_ALLOWED_ORIGINS', 'NOTIFICATION_PROVIDER',
    'NOTIFICATION_ENCRYPTION_KEY', 'SMTP_HOST', 'SMTP_FROM', 'ADMIN_WEB_URL', 'QrSecurity__Keys__k1', 'PAYMENT_ENCRYPTION_KEY', 'CUSTOMER_WEB_URL', 'PLATFORM_HOST']) {
    assert.ok(blue.api.environment[key], `API setting is missing: ${key}`);
  }
  // Worker yalnızca kendi hesabını alır; web imajları hiçbir ayar almaz.
  assert.ok(!Object.keys(blue.worker.environment).some((key) => /JWT|PEPPER|QrSecurity|SMTP|PAYMENT|^DATABASE_URL$/.test(key)));
  for (const name of ['customer-web', 'operations-web', 'admin-web', 'platform-web']) assert.equal(blue[name].environment, undefined, name);

  // Adresler sabit ve çakışmasızdır; yeniden başlayan konteyner Nginx'in bildiği adreste kalır.
  const addresses = [blue, green].flatMap((slot) => Object.values(slot).map((service) => service.networks.restaurant_order_ingress.ipv4_address));
  assert.equal(new Set(addresses).size, 12);
  assert.ok(addresses.every((address) => Number(address.split('.')[3]) < 128));

  // Sunucunun dışına hiçbir yuva portu açılmaz; web konteynerleri veri ağına bağlanmaz.
  assert.deepEqual(blue.api.ports.map((port) => port.host_ip), ['127.0.0.1']);
  assert.ok(Object.entries(blue).every(([name, service]) => name === 'api' || !service.ports));
  assert.deepEqual(Object.keys(blue['customer-web'].networks), ['restaurant_order_ingress']);
});

test('production: only the HTTPS edge is reachable from outside', () => {
  const ingress = compose('compose.ingress.yml').services;
  assert.deepEqual(ingress.ingress.ports.map((port) => port.host_ip), ['127.0.0.1']);
  assert.deepEqual(ingress.edge.ports.map((port) => port.target), [80, 443]);
  const data = compose('compose.data.yml').services;
  assert.equal(data.postgres.ports, undefined);
  assert.deepEqual(data.redis.ports.map((port) => port.host_ip), ['127.0.0.1']);
  assert.ok(!JSON.stringify(data.redis.command).includes(testEnv.REDIS_PASSWORD));
});

test('init-env: generates distinct secrets, validates input and never overwrites a file', () => {
  const input = { domain: 'ornek.com', acmeEmail: 'a@ornek.com', superAdmin: 'b@ornek.com' };
  const [first, second] = [buildProductionEnv(input), buildProductionEnv(input)];
  const secret = (content, name) => content.match(new RegExp(`^${name}=(.+)$`, 'm'))[1];
  for (const name of ['JWT_SECRET', 'PIN_PEPPER_SECRET', 'POSTGRES_PASSWORD', 'NOTIFICATION_ENCRYPTION_KEY', 'PAYMENT_ENCRYPTION_KEY', 'QR_SIGNING_KEY_K1']) {
    assert.ok(secret(first, name).length >= 44, name);
    assert.notEqual(secret(first, name), secret(second, name), name);
  }
  assert.equal(Buffer.from(secret(first, 'QR_SIGNING_KEY_K1'), 'base64').length, 32);
  assert.throws(() => buildProductionEnv({ ...input, domain: 'https://ornek.com' }), /--domain/);
  assert.throws(() => buildProductionEnv({ ...input, superAdmin: 'a@b.co,c@d.co' }), /--super-admin/);

  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'init-env-'));
  try {
    const target = path.join(directory, '.env.production');
    const run = () => spawnSync(process.execPath, ['scripts/ops/init-env.mjs', '--domain', 'ornek.com', '--acme-email', 'a@ornek.com', '--super-admin', 'b@ornek.com', '--output', target], { encoding: 'utf8' });
    const created = run();
    assert.equal(created.status, 0, created.stderr);
    const content = fs.readFileSync(target, 'utf8');
    assert.ok(!created.stdout.includes(secret(content, 'JWT_SECRET')), 'Secrets must not be printed');
    assert.equal(run().status, 1);
    assert.equal(fs.readFileSync(target, 'utf8'), content);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('toRedisUrl: converts the application connection string', () => {
  assert.equal(toRedisUrl('redis://host:6379'), 'redis://host:6379');
  assert.equal(toRedisUrl('host:6379'), 'redis://host:6379');
  assert.equal(toRedisUrl('host:6379,password=p@ss/1,abortConnect=false'), 'redis://:p%40ss%2F1@host:6379');
  assert.equal(toRedisUrl('host:6380,user=app,password=x,ssl=true'), 'rediss://app:x@host:6380');
});

test('smoke: passes only when every endpoint refuses properly and every page is served', async () => {
  const page = { success: true, exitCode: 0, stdout: '<div id="root"></div><script src="/assets/index.js">' };
  const refusing = async ({ expect }) => ({ status: expect[0] });
  const good = await runSmoke({ color: 'green', execute: true, dryRun: false, requestFn: refusing, runner: new FakeCommandRunner(async () => page) });
  assert.equal(good.success, true);

  const open = await runSmoke({ color: 'green', execute: true, dryRun: false, runner: new FakeCommandRunner(async () => page),
    requestFn: async (check) => ({ status: check.id === 'tenant-boundary' ? 200 : check.expect[0] }) });
  assert.equal(open.success, false);
  assert.deepEqual(open.failures, ['tenant-boundary: expected 401, got 200']);

  const blank = await runSmoke({ color: 'green', execute: true, dryRun: false, requestFn: refusing,
    runner: new FakeCommandRunner(async (cmd, args) => (args[1].includes('admin-web') ? { success: false, exitCode: 1 } : page)) });
  assert.deepEqual(blank.failures, ['admin-web: the built page is not served']);
});

test('observe: an answer without figures is not a pass', async () => {
  const empty = await runObserve({ color: 'green', execute: true, fetchMetrics: async () => ({}) });
  assert.equal(empty.status, 'BLOCKED');
  const quiet = await runObserve({ color: 'green', execute: true, fetchMetrics: async () => ({ errorRate: 0, p95LatencyMs: 0 }) });
  assert.equal(quiet.success, true);
});

test('ensureSlotRunning: starts a drained slot and waits until it is healthy', async () => {
  let started = false;
  let polls = 0;
  const runner = new FakeCommandRunner(async (cmd, args) => {
    if (args[0] === 'start') { started = true; return { success: true, exitCode: 0 }; }
    if (!started) return { success: true, exitCode: 0, stdout: 'exited|healthy' };
    return { success: true, exitCode: 0, stdout: ++polls > 8 ? 'running|healthy' : 'running|starting' };
  });
  const result = await ensureSlotRunning(runner, 'blue', { pollIntervalMs: 1 });
  assert.equal(result.success, true);
  assert.deepEqual(result.started, slotContainers('blue'));

  const stuck = new FakeCommandRunner(async (cmd, args) => ({ success: true, exitCode: 0, stdout: args[0] === 'start' ? '' : 'exited|unhealthy' }));
  assert.equal((await ensureSlotRunning(stuck, 'blue', { timeoutMs: 5, pollIntervalMs: 1 })).success, false);
});

test('apply-migrations: runs the pinned image and keeps the password off the command line', async () => {
  const digest = `sha256:${'a'.repeat(64)}`;
  const saved = { ...process.env };
  Object.assign(process.env, { API_IMAGE: 'registry.test/api', API_IMAGE_DIGEST: digest, MIGRATION_DATABASE_URL: 'Host=db;Password=very-secret' });
  try {
    const runner = new FakeCommandRunner(async () => ({ success: true, exitCode: 0, stdout: 'Veritabanı güncel.\n' }));
    assert.equal((await runApplyMigrations({ execute: true, dryRun: false, runner })).success, true);
    const command = runner.calls[0].args.join(' ');
    assert.ok(command.endsWith(`registry.test/api@${digest} migrate`), command);
    assert.ok(!command.includes('very-secret'));
    assert.equal(releaseImageEnv().API_IMAGE_DIGEST, digest);

    delete process.env.MIGRATION_DATABASE_URL;
    assert.equal((await runApplyMigrations({ execute: true, dryRun: false, runner })).success, false);
  } finally {
    for (const key of ['API_IMAGE', 'API_IMAGE_DIGEST', 'MIGRATION_DATABASE_URL']) if (saved[key] === undefined) delete process.env[key]; else process.env[key] = saved[key];
  }
});

test('backup: keeps the newest dumps and ignores other files', () => {
  const files = ['restaurant-order-20260103T000000Z.dump', 'notes.txt', 'restaurant-order-20260101T000000Z.dump', 'restaurant-order-20260102T000000Z.dump', 'restaurant-order-20260101T000000Z.dump.sha256'];
  assert.deepEqual(expiredBackups(files, 2), ['restaurant-order-20260101T000000Z.dump']);
  assert.deepEqual(expiredBackups(files, 5), []);
});

test('restore and bootstrap: refuse to run on incomplete input', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'restore-'));
  try {
    const file = path.join(directory, 'x.dump');
    fs.writeFileSync(file, 'data');
    process.env.POSTGRES_USER = 'postgres';
    process.env.POSTGRES_DB = 'restaurant_order_prod';
    assert.match((await runRestore({ file })).error, /Sağlama dosyası yok/);
    fs.writeFileSync(`${file}.sha256`, `${'0'.repeat(64)}  x.dump\n`);
    assert.match((await runRestore({ file, execute: true, confirmRestore: true })).error, /bozulmuş/);
    assert.match((await runRestore({})).error, /--file/);
    assert.match((await runBootstrap({ execute: true })).error, /Eksik ayar/);
  } finally {
    delete process.env.POSTGRES_USER;
    delete process.env.POSTGRES_DB;
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('monitor: a healthy system is silent, every fault and every blind spot is reported once', () => {
  const healthy = {
    slot: 'blue', stopped: [], sites: { api: 200 }, requests: { requests: 100, serverErrors: 0, errorRate: 0, p95LatencyMs: 50 },
    stuckMessages: 0, backupAgeHours: 3, freeDiskPercent: 60, certificateDays: 70,
  };
  assert.deepEqual(findProblems(healthy), []);
  assert.deepEqual(findProblems({ ...healthy, requests: { requests: 2, serverErrors: 1, errorRate: 0.5, p95LatencyMs: 9000 } }), [], 'Too few requests to judge');

  const ids = (measurement) => findProblems(measurement).map((problem) => problem.id);
  assert.deepEqual(ids({ ...healthy, requests: { requests: 100, serverErrors: 5, errorRate: 0.05, p95LatencyMs: 2000 } }), ['errors', 'latency']);
  assert.deepEqual(ids({ slot: null, stopped: ['x'], sites: { api: 503 }, requests: null, stuckMessages: null, backupAgeHours: null, freeDiskPercent: 5, certificateDays: null }),
    ['slot', 'containers', 'site-api', 'requests', 'queue', 'backup', 'disk', 'certificate']);

  const disk = [{ id: 'disk', text: 'Disk dolu.' }];
  assert.deepEqual(describeChange([], disk), ['SORUN: Disk dolu.']);
  assert.deepEqual(describeChange(['disk'], disk), []);
  assert.deepEqual(describeChange(['disk'], []), ['DÜZELDİ: disk']);
});

test('publish-images: writes the pushed digests and refuses an image without one', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'publish-'));
  const output = path.join(directory, 'release-manifest.json');
  try {
    const runner = new FakeCommandRunner(async (cmd, args) => ({ success: true, exitCode: 0, stdout: args[0] === 'push' ? `v1.2.3: digest: sha256:${'b'.repeat(64)} size: 1` : '' }));
    await publishImages({ registry: 'ghcr.io/acme/app', version: '1.2.3', runner, output, env: { VITE_FIREBASE_APP_ID: 'public-id' } });
    const loaded = loadReleaseManifest(output);
    assert.equal(loaded.success, true, loaded.error);
    assert.deepEqual(loaded.manifest.images['admin-web'], { repository: 'ghcr.io/acme/app/admin-web', tag: 'v1.2.3', digest: `sha256:${'b'.repeat(64)}` });
    const builds = runner.calls.filter((call) => call.args[0] === 'build').map((call) => call.args.join(' '));
    assert.equal(builds.length, 6);
    assert.ok(builds.filter((build) => build.includes('VITE_FIREBASE_APP_ID=public-id')).length === 4, 'Only web images take web settings');

    const silent = new FakeCommandRunner(async () => ({ success: true, exitCode: 0, stdout: '' }));
    await assert.rejects(publishImages({ registry: 'r', version: '1.2.3', runner: silent, output }), /özet yok/);
    await assert.rejects(publishImages({ registry: 'r', version: 'latest', runner, output }), /Kullanım/);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('demo: only the Vercel builds switch it on, and unknown API calls never fall back to the page', () => {
  const read = (file) => fs.readFileSync(file, 'utf8');
  for (const file of ['deploy/docker/Dockerfile.web', 'compose.yml', 'compose.prod.blue.yml', 'compose.prod.green.yml', 'scripts/ops/publish-images.mjs']) {
    assert.ok(!read(file).includes('VITE_DEMO_MODE'), `${file} must not build the demo`);
  }
  for (const app of ['customer-web', 'operations-web', 'admin-web', 'platform-web']) {
    const vercel = JSON.parse(read(`apps/${app}/vercel.json`));
    assert.match(vercel.buildCommand, /^VITE_DEMO_MODE=1 pnpm build/);
    assert.ok(!new RegExp(`^${vercel.rewrites[0].source}$`).test('/api/v1/auth/me'));
    assert.ok(new RegExp(`^${vercel.rewrites[0].source}$`).test('/q/demo-kadikoy-1'));
    assert.match(read(`apps/${app}/src/main.tsx`), /VITE_DEMO_MODE === '1'/);
  }
});
