import { parseArgs, logStep } from './lib/common.mjs';
import { defaultCommandRunner } from './lib/command-runner.mjs';
import { DATA_NETWORK, imageReference, releaseImageEnv } from './lib/slots.mjs';

/**
 * Bekleyen veritabanı geçişlerini yeni sürümün API imajıyla uygular; sunucuda .NET SDK gerekmez. Trafik hâlâ eski
 * yuvadadır: geçişler yalnızca ekleme yaptığı için eski sürüm çalışmayı sürdürür (migration-check bunu denetler).
 */
export async function runApplyMigrations(options = {}) {
  const flags = parseArgs(process.argv.slice(2), options);
  const runner = options.runner || defaultCommandRunner;

  if (!flags.execute) {
    logStep('APPLY-MIGRATIONS', 'DRY-RUN', '[SIMULATED] Would run the new API image with the migrate command.');
    return { success: true, dryRun: true };
  }

  const env = releaseImageEnv(options);
  const image = imageReference('api', env);
  if (!image) return fail('API image repository or digest is missing; a release manifest is required.');
  if (!process.env.MIGRATION_DATABASE_URL) return fail('MIGRATION_DATABASE_URL is not set.');

  logStep('APPLY-MIGRATIONS', 'RUNNING', 'Applying pending migrations with the new API image...');
  // Değer komut satırına yazılmaz: `-e AD` biçimi onu bu sürecin ortamından alır.
  const result = await runner.run('docker', [
    'run', '--rm', '--read-only', '--tmpfs', '/tmp', '--network', options.network || process.env.MIGRATION_NETWORK || DATA_NETWORK,
    '-e', 'MIGRATION_DATABASE_URL', '-e', 'ASPNETCORE_ENVIRONMENT=Production', image, 'migrate',
  ], { timeoutMs: 15 * 60 * 1000 });

  const output = `${result.stdout}${result.stderr}`.trim();
  if (!result.success) return fail(`Migration failed: ${output}`);
  logStep('APPLY-MIGRATIONS', 'PASS', result.stdout.trim().split('\n').at(-1));
  return { success: true, output };

  function fail(error) {
    logStep('APPLY-MIGRATIONS', 'FAIL', error);
    return { success: false, error };
  }
}

if (process.argv[1] && process.argv[1].endsWith('apply-migrations.mjs')) {
  const result = await runApplyMigrations();
  if (!result.success) process.exit(1);
}
