import { resolveDigests } from './manifest.mjs';

/** Bir yuvadaki altı servis. Konteyner adı: restaurant-order-<servis>-<renk>. */
export const SLOT_SERVICES = ['api', 'worker', 'customer-web', 'operations-web', 'admin-web', 'platform-web'];

export const slotContainers = (color) => SLOT_SERVICES.map((service) => `restaurant-order-${service}-${color}`);

/** Yuvaların ortak Docker ağları. Veri ağı dışarıya kapalıdır. */
export const INGRESS_NETWORK = 'restaurant_order_ingress';
export const DATA_NETWORK = 'restaurant_order_data';

const DIGEST_FIELDS = {
  api: 'apiDigest', worker: 'workerDigest', 'customer-web': 'customerWebDigest',
  'operations-web': 'operationsWebDigest', 'admin-web': 'adminWebDigest', 'platform-web': 'platformWebDigest',
};

/**
 * Sürüm bildirimindeki imaj adı ve özetlerini compose'un beklediği ortam değişkenlerine çevirir. Compose dosyaları
 * özet verilmeden hiç çözülmez; bu yüzden durdurma ve başlatma komutları da bu ortamla çalışır.
 */
export function releaseImageEnv(options = {}) {
  const digests = resolveDigests(options);
  const env = {};
  for (const service of SLOT_SERVICES) {
    const key = `${service.toUpperCase().replaceAll('-', '_')}_IMAGE`;
    const repository = process.env[key] || digests.manifest?.images?.[service]?.repository;
    const digest = digests[DIGEST_FIELDS[service]];
    if (repository) env[key] = repository;
    if (digest) env[`${key}_DIGEST`] = digest;
  }
  return env;
}

/** Tek bir servisin değişmez imaj adresi: depo@sha256:… */
export function imageReference(service, env) {
  const key = `${service.toUpperCase().replaceAll('-', '_')}_IMAGE`;
  return env[key] && env[`${key}_DIGEST`] ? `${env[key]}@${env[`${key}_DIGEST`]}` : null;
}

async function inspect(runner, container) {
  const result = await runner.run('docker', [
    'inspect', '--format', '{{.State.Status}}|{{if .State.Health}}{{.State.Health.Status}}{{else}}no-healthcheck{{end}}', container,
  ]);
  const [state, health] = (result.stdout || '').trim().split('|');
  return { exists: result.success, state, health };
}

/**
 * Boşaltılmış (durdurulmuş) bir yuvayı yeniden çalıştırır ve sağlıklı olmasını bekler. Durmuş konteynerin adı
 * çözülemediği için bu yapılmadan Nginx eski yuvaya döndürülemez. Çalışan yuvaya dokunmaz.
 */
export async function ensureSlotRunning(runner, color, { timeoutMs = 45000, pollIntervalMs = 1000 } = {}) {
  const stopped = [];
  for (const container of slotContainers(color)) {
    const status = await inspect(runner, container);
    if (status.exists && status.state === 'exited') stopped.push(container);
  }
  if (stopped.length === 0) return { success: true, started: [] };

  const start = await runner.run('docker', ['start', ...stopped]);
  if (!start.success) return { success: false, error: `Could not start slot '${color}': ${start.stderr || start.stdout}` };

  const deadline = Date.now() + timeoutMs;
  let pending = stopped;
  while (pending.length > 0) {
    const waiting = [];
    for (const container of pending) {
      const { state, health } = await inspect(runner, container);
      if (state !== 'running' || (health && !['healthy', 'no-healthcheck'].includes(health))) waiting.push(container);
    }
    pending = waiting;
    if (pending.length === 0) break;
    if (Date.now() >= deadline) return { success: false, error: `Slot '${color}' did not become healthy: ${pending.join(', ')}` };
    await new Promise((resolve) => setTimeout(resolve, pollIntervalMs));
  }
  return { success: true, started: stopped };
}
