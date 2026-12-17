import fs from 'node:fs';
import { defaultCommandRunner } from '../blue-green/lib/command-runner.mjs';
import { isValidDigest } from '../blue-green/lib/manifest.mjs';
import { SLOT_SERVICES } from '../blue-green/lib/slots.mjs';

const FIREBASE = ['API_KEY', 'APP_ID', 'PROJECT_ID', 'MESSAGING_SENDER_ID', 'VAPID_KEY'].map((name) => `VITE_FIREBASE_${name}`);

/** Altı imajı derler, kayıt deposuna gönderir ve özetlerini yayın betiklerinin okuduğu bildirime yazar. */
export async function publishImages({ registry, version, runner = defaultCommandRunner, output = 'release-manifest.json', env = process.env, now = new Date() }) {
  if (!registry || !/^\d+\.\d+\.\d+$/.test(version ?? '')) throw new Error('Kullanım: publish-images.mjs --registry <depo> --version <1.2.3>');
  const docker = async (args) => {
    const result = await runner.run('docker', args, { timeoutMs: 20 * 60 * 1000 });
    if (!result.success) throw new Error(`docker ${args[0]} başarısız: ${result.stderr || result.stdout}`);
    return `${result.stdout}\n${result.stderr}`;
  };

  const images = {};
  for (const service of SLOT_SERVICES) {
    const web = service.endsWith('-web');
    const repository = `${registry}/${service}`;
    const tag = `v${version}`;
    const buildArgs = web ? [`APP_NAME=${service}`, ...FIREBASE.filter((name) => env[name]).map((name) => `${name}=${env[name]}`)] : [];
    await docker(['build', '-f', `deploy/docker/Dockerfile.${web ? 'web' : service}`, ...buildArgs.flatMap((arg) => ['--build-arg', arg]), '-t', `${repository}:${tag}`, '.']);
    const digest = (await docker(['push', `${repository}:${tag}`])).match(/digest: (sha256:[a-f0-9]{64})/)?.[1];
    if (!isValidDigest(digest)) throw new Error(`${service}: gönderim çıktısında özet yok.`);
    images[service] = { repository, tag, digest };
    console.log(`${repository}:${tag} ${digest}`);
  }

  const manifest = { version, releaseId: `rel-${version}`, createdAt: now.toISOString(), images };
  fs.writeFileSync(output, `${JSON.stringify(manifest, null, 2)}\n`);
  return manifest;
}

if (process.argv[1] && process.argv[1].endsWith('publish-images.mjs')) {
  const args = process.argv.slice(2);
  const value = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
  try {
    await publishImages({ registry: value('--registry'), version: value('--version') });
  } catch (err) {
    console.error(err.message);
    process.exit(1);
  }
}
