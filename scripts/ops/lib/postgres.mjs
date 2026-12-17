import fs from 'node:fs';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { pipeline } from 'node:stream/promises';

export const POSTGRES_CONTAINER = 'restaurant-order-postgres';

/**
 * PostgreSQL konteynerinin içinde komut çalıştırır. Konteyner içi yerel soket parola istemediği için komut satırında
 * ve günlükte parola yer almaz. `output` ve `input` dosya yollarıdır; büyük yedekler belleğe alınmaz.
 */
export async function execInPostgres(args, { input, output, env = {}, text } = {}) {
  const passed = Object.keys(env).flatMap((name) => ['-e', name]);
  const child = spawn('docker', ['exec', '-i', ...passed, POSTGRES_CONTAINER, ...args], { env: { ...process.env, ...env }, stdio: ['pipe', 'pipe', 'pipe'] });
  const exit = new Promise((resolve, reject) => { child.on('error', reject); child.on('close', resolve); });
  let stdout = '';
  let stderr = '';
  child.stderr.on('data', (chunk) => { stderr += chunk; });
  child.stdin.on('error', () => { /* Süreç erken bittiyse nedeni çıkış kodu ve stderr söyler. */ });

  const reading = output
    ? pipeline(child.stdout, fs.createWriteStream(output, { mode: 0o600 }))
    : new Promise((resolve) => { child.stdout.on('data', (chunk) => { stdout += chunk; }); child.stdout.on('end', resolve); });
  if (input) await pipeline(fs.createReadStream(input), child.stdin).catch(() => {});
  else child.stdin.end(text ?? '');

  const [code] = await Promise.all([exit, reading]);
  return { success: code === 0, stdout: stdout.trim(), stderr: stderr.trim() };
}

export async function query(user, database, sql) {
  const result = await execInPostgres(['psql', '-U', user, '-d', database, '-v', 'ON_ERROR_STOP=1', '-X', '-At', '-f', '-'], { text: sql });
  if (!result.success) throw new Error(`SQL failed on '${database}': ${result.stderr}`);
  return result.stdout;
}

/** Yedeğin kaynağıyla karşılaştırılan özet: uygulanan son geçiş, tablo ve satır düzeyi güvenlik politikası sayısı. */
export const fingerprint = (user, database) => query(user, database, `
  SELECT (SELECT max("MigrationId") FROM public."__EFMigrationsHistory")
    || '|' || (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE c.relkind = 'r' AND n.nspname NOT IN ('pg_catalog', 'information_schema'))
    || '|' || (SELECT count(*) FROM pg_policy);`);

export async function sha256(file) {
  const hash = crypto.createHash('sha256');
  await pipeline(fs.createReadStream(file), hash);
  return hash.digest('hex');
}

export function requireEnv(...names) {
  const missing = names.filter((name) => !process.env[name]);
  if (missing.length > 0) throw new Error(`Eksik ayar: ${missing.join(', ')}. Komutu \`node --env-file=.env.production …\` ile çalıştırın.`);
  return Object.fromEntries(names.map((name) => [name, process.env[name]]));
}

/** Ad, SQL tanımlayıcısına yazılır; yalnızca küçük harf, rakam ve alt çizgi kabul edilir. */
export function assertDatabaseName(name) {
  if (!/^[a-z_][a-z0-9_]{0,62}$/.test(name)) throw new Error(`Geçersiz veritabanı adı: ${name}`);
  return name;
}
