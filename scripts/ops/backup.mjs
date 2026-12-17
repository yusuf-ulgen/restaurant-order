import fs from 'node:fs';
import path from 'node:path';
import { parseArgs, logStep } from '../blue-green/lib/common.mjs';
import { assertDatabaseName, execInPostgres, fingerprint, query, requireEnv, sha256 } from './lib/postgres.mjs';

export const backupDirectory = () => path.resolve(process.env.BACKUP_DIR || 'backups');

/** Saklama sınırını aşan en eski yedekleri seçer. Adlar zaman damgasıyla sıralanır. */
export function expiredBackups(files, keep) {
  return files.filter((file) => /^restaurant-order-\d{8}T\d{6}Z\.dump$/.test(file)).sort().slice(0, -keep || undefined);
}

/**
 * Yedek alır ve her yedeği geçici bir veritabanına geri yükleyerek sınar. Geri yüklenemeyen yedek başarılı sayılmaz;
 * yayın hattı da yalnızca sınanmış yedekten sonra geçiş uygular.
 *
 * Veritabanı yönetilen bir hizmetteyse bu betik kullanılamaz: operatör anlık görüntüyü alıp BACKUP_VERIFIED=true verir.
 */
export async function runBackup(options = {}) {
  const flags = parseArgs(process.argv.slice(2), options);
  if (!flags.execute) {
    logStep('BACKUP', 'DRY-RUN', '[SIMULATED] Would dump the database and test the dump by restoring it.');
    return { success: true, dryRun: true };
  }
  if (process.env.BACKUP_VERIFIED === 'true') {
    logStep('BACKUP', 'PASS', 'BACKUP_VERIFIED=true: the operator confirmed an external snapshot. No dump was taken.');
    return { success: true, external: true };
  }

  const started = Date.now();
  let scratch = null;
  let file = null;
  let user = null;
  try {
    const env = requireEnv('POSTGRES_USER', 'POSTGRES_DB');
    user = env.POSTGRES_USER;
    const database = assertDatabaseName(env.POSTGRES_DB);
    const keep = Math.max(1, Number(process.env.BACKUP_KEEP) || 14);
    const directory = backupDirectory();
    fs.mkdirSync(directory, { recursive: true, mode: 0o700 });

    const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
    const finalFile = path.join(directory, `restaurant-order-${stamp}.dump`);
    file = `${finalFile}.partial`;
    const expected = await fingerprint(user, database);

    logStep('BACKUP', 'RUNNING', `Dumping '${database}'...`);
    const dump = await execInPostgres(['pg_dump', '-U', user, '-d', database, '-Fc'], { output: file });
    if (!dump.success) throw new Error(`pg_dump failed: ${dump.stderr}`);

    logStep('BACKUP', 'RUNNING', 'Testing the dump by restoring it to a temporary database...');
    scratch = assertDatabaseName(`backup_check_${stamp.toLowerCase()}`);
    await query(user, 'postgres', `CREATE DATABASE ${scratch} TEMPLATE template0;`);
    const restore = await execInPostgres(['pg_restore', '-U', user, '-d', scratch, '--exit-on-error'], { input: file });
    if (!restore.success) throw new Error(`The dump could not be restored: ${restore.stderr}`);
    const actual = await fingerprint(user, scratch);
    if (actual !== expected) throw new Error(`The restored dump differs from the source (${actual} instead of ${expected}).`);

    fs.renameSync(file, finalFile);
    file = null;
    fs.writeFileSync(`${finalFile}.sha256`, `${await sha256(finalFile)}  ${path.basename(finalFile)}\n`, { mode: 0o600 });
    for (const old of expiredBackups(fs.readdirSync(directory), keep)) {
      fs.rmSync(path.join(directory, old));
      fs.rmSync(path.join(directory, `${old}.sha256`), { force: true });
    }

    const megabytes = (fs.statSync(finalFile).size / 1024 / 1024).toFixed(1);
    logStep('BACKUP', 'PASS', `${path.basename(finalFile)} (${megabytes} MB) was taken and restored successfully in ${Math.round((Date.now() - started) / 1000)}s.`);
    return { success: true, file: finalFile };
  } catch (err) {
    logStep('BACKUP', 'FAIL', err.message);
    return { success: false, error: err.message };
  } finally {
    if (file) fs.rmSync(file, { force: true });
    if (scratch) await query(user, 'postgres', `DROP DATABASE IF EXISTS ${scratch} WITH (FORCE);`).catch((err) => logStep('BACKUP', 'FAIL', `Temporary database was not removed: ${err.message}`));
  }
}

if (process.argv[1] && process.argv[1].endsWith('backup.mjs')) {
  const result = await runBackup();
  if (!result.success) process.exit(1);
}
