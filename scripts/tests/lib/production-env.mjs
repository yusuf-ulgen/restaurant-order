import { buildProductionEnv } from '../../ops/init-env.mjs';
import { SLOT_SERVICES } from '../../blue-green/lib/slots.mjs';

/** Kurulum betiğinin ürettiği ayarların ayrıştırılmış hâli; compose dosyaları testte de gerçek ayar kümesiyle çözülür. */
export function productionTestEnv(overrides = {}) {
  const content = buildProductionEnv({ domain: 'example.test', acmeEmail: 'ops@example.test', superAdmin: 'admin@example.test' });
  const env = Object.fromEntries(content.split('\n').filter((line) => /^[A-Z]/.test(line)).map((line) => {
    const at = line.indexOf('=');
    return [line.slice(0, at), line.slice(at + 1)];
  }));
  for (const [index, service] of SLOT_SERVICES.entries()) {
    env[`${service.toUpperCase().replaceAll('-', '_')}_IMAGE_DIGEST`] = `sha256:${String(index + 1).repeat(64)}`;
  }
  return { ...env, SMTP_HOST: 'smtp.example.test', SMTP_FROM: 'noreply@example.test', ...overrides };
}
