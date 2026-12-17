import fs from 'node:fs';
import path from 'node:path';
import { logStep } from '../blue-green/lib/common.mjs';
import { defaultCommandRunner } from '../blue-green/lib/command-runner.mjs';
import { slotContainers } from '../blue-green/lib/slots.mjs';
import { assertDatabaseName, execInPostgres, fingerprint, query, requireEnv, sha256 } from './lib/postgres.mjs';

/**
 * Yedeği yeni bir veritabanına yükler, sonra adları değiştirerek onu canlı yapar. Eski veritabanı silinmez;
 * `<ad>_before_<zaman>` adıyla durur. Yükleme başarısız olursa canlı veritabanına hiç dokunulmamıştır.
 *
 *   node --env-file=.env.production scripts/ops/restore.mjs --file backups/….dump                      (yalnızca denetler)
 *   node --env-file=.env.production scripts/ops/restore.mjs --file backups/….dump --execute --confirm-restore
 */
export async function runRestore({ file, execute = false, confirmRestore = false, runner = defaultCommandRunner } = {}) {
  try {
    if (!file || !fs.existsSync(file)) throw new Error('--file ile var olan bir yedek dosyası verin.');
    const { POSTGRES_USER: user, POSTGRES_DB } = requireEnv('POSTGRES_USER', 'POSTGRES_DB');
    const database = assertDatabaseName(POSTGRES_DB);

    const checksumFile = `${file}.sha256`;
    if (!fs.existsSync(checksumFile)) throw new Error(`Sağlama dosyası yok: ${checksumFile}`);
    if (fs.readFileSync(checksumFile, 'utf8').split(/\s/)[0] !== await sha256(file)) throw new Error('Yedek dosyası bozulmuş: sağlama değeri tutmuyor.');
    logStep('RESTORE', 'PASS', `${path.basename(file)} is intact.`);

    if (!execute) {
      logStep('RESTORE', 'DRY-RUN', `[SIMULATED] Would replace '${database}'. The current database would be kept under another name.`);
      return { success: true, dryRun: true };
    }
    if (!confirmRestore) throw new Error('Geri yükleme canlı veriyi değiştirir; --confirm-restore gerekir.');

    const running = [];
    for (const container of ['blue', 'green'].flatMap(slotContainers).filter((name) => /-(api|worker)-/.test(name))) {
      const state = await runner.run('docker', ['inspect', '--format', '{{.State.Status}}', container]);
      if (state.success && state.stdout.trim() === 'running') running.push(container);
    }
    if (running.length > 0) throw new Error(`Önce yazan servisleri durdurun: docker stop ${running.join(' ')}`);

    const stamp = new Date().toISOString().replace(/\D/g, '').slice(0, 14);
    const incoming = assertDatabaseName(`${database}_incoming_${stamp}`);
    const previous = assertDatabaseName(`${database}_before_${stamp}`);

    logStep('RESTORE', 'RUNNING', `Restoring into '${incoming}'...`);
    await query(user, 'postgres', `CREATE DATABASE ${incoming} TEMPLATE template0;`);
    const restore = await execInPostgres(['pg_restore', '-U', user, '-d', incoming, '--exit-on-error'], { input: file });
    if (!restore.success) {
      await query(user, 'postgres', `DROP DATABASE IF EXISTS ${incoming} WITH (FORCE);`);
      throw new Error(`Yedek yüklenemedi, canlı veritabanı değişmedi: ${restore.stderr}`);
    }
    const summary = await fingerprint(user, incoming);

    await query(user, 'postgres', `
      SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname IN ('${database}', '${incoming}') AND pid <> pg_backend_pid();
      BEGIN;
      ALTER DATABASE ${database} RENAME TO ${previous};
      ALTER DATABASE ${incoming} RENAME TO ${database};
      COMMIT;`);

    logStep('RESTORE', 'PASS', `'${database}' now holds the backup (${summary}). The replaced data is kept in '${previous}'.`);
    return { success: true, previous };
  } catch (err) {
    logStep('RESTORE', 'FAIL', err.message);
    return { success: false, error: err.message };
  }
}

if (process.argv[1] && process.argv[1].endsWith('restore.mjs')) {
  const args = process.argv.slice(2);
  const result = await runRestore({ file: args[args.indexOf('--file') + 1], execute: args.includes('--execute'), confirmRestore: args.includes('--confirm-restore') });
  if (!result.success) process.exit(1);
}
