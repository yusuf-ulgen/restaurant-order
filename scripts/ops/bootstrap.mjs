import fs from 'node:fs';
import path from 'node:path';
import { logStep } from '../blue-green/lib/common.mjs';
import { defaultCommandRunner } from '../blue-green/lib/command-runner.mjs';
import { REDIS_ACTIVE_SLOT_KEY, getRedisKey, setRedisKey } from '../blue-green/lib/redis-state.mjs';
import { DATA_NETWORK, INGRESS_NETWORK } from '../blue-green/lib/slots.mjs';
import { runApplyMigrations } from '../blue-green/apply-migrations.mjs';
import { startSlot } from '../blue-green/deploy-inactive.mjs';
import { runHealthCheck } from '../blue-green/health-check.mjs';
import { runSmoke } from '../blue-green/smoke.mjs';
import { buildUpstreamConfig } from '../blue-green/cutover.mjs';
import { execInPostgres, requireEnv } from './lib/postgres.mjs';

const FIRST_SLOT = 'blue';

/**
 * İlk kurulum. Yalnızca bir kez çalışır: Redis'te etkin yuva kayıtlıysa durur ve yayın hattına yönlendirir.
 * Yarıda kalırsa yeniden çalıştırılabilir; her adım daha önce yapılanı bozmadan sürer.
 *
 *   node --env-file=.env.production scripts/ops/bootstrap.mjs --execute
 */
export async function runBootstrap({ execute = false, runner = defaultCommandRunner } = {}) {
  const docker = async (args, label, timeoutMs = 10 * 60 * 1000) => {
    const result = await runner.run('docker', args, { timeoutMs });
    if (!result.success) throw new Error(`${label}: ${result.stderr || result.stdout}`);
    return result.stdout;
  };
  const step = async (name, action) => {
    logStep('BOOTSTRAP', 'RUNNING', name);
    const result = await action();
    if (result?.success === false) throw new Error(`${name}: ${result.error}`);
    return result;
  };

  try {
    const env = requireEnv('BASE_DOMAIN', 'ACME_EMAIL', 'POSTGRES_USER', 'POSTGRES_DB', 'POSTGRES_PASSWORD', 'REDIS_PASSWORD', 'DATABASE_URL',
      'WORKER_DATABASE_URL', 'MIGRATION_DATABASE_URL', 'REDIS_URL', 'DEPLOY_REDIS_URL', 'APP_RUNTIME_PASSWORD', 'WORKER_RUNTIME_PASSWORD',
      'JWT_SECRET', 'PIN_PEPPER_SECRET', 'NOTIFICATION_ENCRYPTION_KEY', 'QR_SIGNING_KEY_K1', 'CORS_ALLOWED_ORIGINS');
    if (!process.env.SMTP_HOST && !process.env.WEBHOOK_NOTIFICATION_URL) throw new Error('SMTP_HOST boş: davet ve parola e-postaları gönderilemez, API açılmaz.');

    if (!execute) {
      logStep('BOOTSTRAP', 'DRY-RUN', `[SIMULATED] Settings are complete. Would install the system for ${env.BASE_DOMAIN}; run again with --execute.`);
      return { success: true, dryRun: true };
    }

    await step('Preparing Docker networks', async () => {
      const prefix = process.env.INGRESS_PREFIX || '172.30.80';
      const subnet = `${prefix}.0/24`;
      for (const [network, args] of [[INGRESS_NETWORK, ['--subnet', subnet, '--ip-range', `${prefix}.128/25`]], [DATA_NETWORK, ['--internal']]]) {
        if (!(await runner.run('docker', ['network', 'inspect', network])).success) await docker(['network', 'create', ...args, network], `Network ${network}`);
      }
      // API, iletilen istemci adresine yalnızca bu ağdan gelirse güvenir.
      const actual = (await docker(['network', 'inspect', '--format', '{{range .IPAM.Config}}{{.Subnet}} {{end}}', INGRESS_NETWORK], 'Network inspect')).trim();
      if (!actual.split(' ').includes(subnet)) throw new Error(`${INGRESS_NETWORK} ağı ${actual} kullanıyor, ${subnet} bekleniyordu. Ağ bu sisteme ait değilse kaldırın veya INGRESS_PREFIX ile başka bir aralık seçin.`);
    });

    await step('Starting PostgreSQL and Redis', () => docker(['compose', '-p', 'restaurant-order-data', '-f', 'compose.data.yml', 'up', '-d', '--wait', '--quiet-pull'], 'Data services'));

    const active = await getRedisKey(REDIS_ACTIVE_SLOT_KEY, { required: true });
    if (!active.success) throw new Error(`Redis: ${active.error}`);
    if (active.value) throw new Error(`Sistem zaten kurulu (etkin yuva: ${active.value}). Yeni sürüm için yayın hattını kullanın.`);

    await step('Creating restricted database accounts', async () => {
      for (const [file, name] of [['001_create_runtime_login_role.sql', 'APP_RUNTIME_PASSWORD'], ['002_create_worker_login_role.sql', 'WORKER_RUNTIME_PASSWORD']]) {
        const result = await execInPostgres(['psql', '-U', env.POSTGRES_USER, '-d', env.POSTGRES_DB, '-v', 'ON_ERROR_STOP=1', '-X', '-q', '-f', '-'],
          { input: path.join('deploy/bootstrap', file), env: { [name]: env[name] } });
        if (!result.success) throw new Error(`${file}: ${result.stderr}`);
      }
    });
    await step('Applying database migrations', () => runApplyMigrations({ execute: true, dryRun: false, runner }));
    await step(`Starting slot '${FIRST_SLOT}'`, () => startSlot(FIRST_SLOT, { runner }));
    await step('Checking health', () => runHealthCheck({ color: FIRST_SLOT, execute: true, dryRun: false }));
    await step('Running smoke checks', () => runSmoke({ color: FIRST_SLOT, execute: true, dryRun: false, runner }));

    await step('Starting the HTTPS edge', async () => {
      const confD = path.join(process.env.NGINX_CONF_DIR || './deploy/nginx', 'conf.d');
      fs.mkdirSync(confD, { recursive: true });
      fs.writeFileSync(path.join(confD, 'upstream.conf'), buildUpstreamConfig(FIRST_SLOT), 'utf8');
      await docker(['compose', '-p', 'restaurant-order-ingress', '-f', 'compose.ingress.yml', 'up', '-d', '--wait', '--quiet-pull'], 'Ingress');
    });
    await step('Recording the active slot', () => setRedisKey(REDIS_ACTIVE_SLOT_KEY, FIRST_SLOT, { required: true }));

    logStep('BOOTSTRAP', 'PASS', `Installed. Open https://admin.${env.BASE_DOMAIN} once DNS points to this server.`);
    return { success: true };
  } catch (err) {
    logStep('BOOTSTRAP', 'FAIL', err.message);
    return { success: false, error: err.message };
  }
}

if (process.argv[1] && process.argv[1].endsWith('bootstrap.mjs')) {
  const result = await runBootstrap({ execute: process.argv.includes('--execute') });
  if (!result.success) process.exit(1);
}
