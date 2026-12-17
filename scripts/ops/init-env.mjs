import crypto from 'node:crypto';
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';

const hex = (bytes) => crypto.randomBytes(bytes).toString('hex');

/**
 * Üretim ayar dosyasını rastgele sırlarla üretir. Sırlar ekrana yazılmaz. SMTP bilgilerini operatör dosyaya kendisi girer.
 *
 *   node scripts/ops/init-env.mjs --domain ornek.com --acme-email teknik@ornek.com --super-admin yonetici@ornek.com
 */
export function buildProductionEnv({ domain, acmeEmail, superAdmin }) {
  if (!/^(?=.{4,253}$)([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/.test(domain ?? '')) throw new Error('--domain geçerli bir alan adı olmalı (örnek: ornek.com).');
  for (const [name, value] of [['--acme-email', acmeEmail], ['--super-admin', superAdmin]]) {
    if (!/^[^\s@,]+@[^\s@,]+\.[^\s@,]+$/.test(value ?? '')) throw new Error(`${name} geçerli bir e-posta olmalı.`);
  }

  const [postgres, app, worker, redis] = [hex(24), hex(24), hex(24), hex(24)];
  const database = 'restaurant_order_prod';
  const connection = (user, password, pool) => `Host=restaurant-order-postgres;Port=5432;Database=${database};Username=${user};Password=${password};Maximum Pool Size=${pool};GSS Encryption Mode=Disable`;
  const web = (name) => `https://${name}.${domain}`;

  return `# Üretim ayarları. GİZLİDİR: Git'e eklenmez, e-postayla gönderilmez. Bir kopyasını parola kasasında saklayın;
# bu dosya kaybolursa yedekteki ödeme anahtarları açılamaz ve basılı QR kodları geçersizleşir.

# --- Alan adı ve erişim ---
BASE_DOMAIN=${domain}
ACME_EMAIL=${acmeEmail}
CUSTOMER_WEB_URL=${web('order')}
ADMIN_WEB_URL=${web('admin')}
CORS_ALLOWED_ORIGINS=${['order', 'ops', 'admin', 'platform'].map(web).join(',')}
SUPER_ADMIN_EMAILS=${superAdmin}
# Süper Admin uygulamasını açabilen adresler, boşlukla ayrılır. Varsayılan değerle dışarıdan kimse açamaz.
PLATFORM_ALLOWED_IPS=127.0.0.1/32

# --- E-posta: sağlayıcınızın STARTTLS bilgileri (zorunlu; boşken API açılmaz) ---
SMTP_HOST=
SMTP_PORT=587
SMTP_USERNAME=
SMTP_PASSWORD=
SMTP_FROM=
SMTP_FROM_NAME=Restoran Sipariş

# --- Veri servisleri ---
POSTGRES_USER=postgres
POSTGRES_PASSWORD=${postgres}
POSTGRES_DB=${database}
REDIS_PASSWORD=${redis}
APP_RUNTIME_PASSWORD=${app}
WORKER_RUNTIME_PASSWORD=${worker}
DATABASE_URL=${connection('restaurant_app_user', app, 80)}
WORKER_DATABASE_URL=${connection('restaurant_worker_user', worker, 20)}
MIGRATION_DATABASE_URL=${connection('postgres', postgres, 5)}
REDIS_URL=restaurant-order-redis:6379,password=${redis}
# Yayın betikleri sunucuda çalışır ve Redis'e yerel porttan ulaşır.
DEPLOY_REDIS_URL=127.0.0.1:6379,password=${redis}

# --- Uygulama sırları ---
JWT_SECRET=${hex(48)}
PIN_PEPPER_SECRET=${hex(32)}
NOTIFICATION_ENCRYPTION_KEY=${hex(32)}
PAYMENT_ENCRYPTION_KEY=${hex(32)}
QR_SIGNING_KEY_ID=k1
QR_SIGNING_KEY_K1=${crypto.randomBytes(32).toString('base64')}

# --- Yayın, yedek ve izleme ---
NGINX_CONF_DIR=./.production/nginx
BACKUP_DIR=./backups
BACKUP_KEEP=14
# İzleme betiği sorun ve düzelme bildirimini buraya gönderir: {"text": "…"} (Slack uyumlu https adresi).
ALERT_WEBHOOK_URL=
`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const value = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
  const target = value('--output') || '.env.production';
  try {
    const content = buildProductionEnv({ domain: value('--domain'), acmeEmail: value('--acme-email'), superAdmin: value('--super-admin') });
    // 'wx': var olan dosyanın üzerine asla yazılmaz; içindeki sırlar geri getirilemez.
    fs.writeFileSync(target, content, { flag: 'wx', mode: 0o600 });
    console.log(`${target} oluşturuldu. Şimdi SMTP bilgilerini ve PLATFORM_ALLOWED_IPS değerini girin.`);
  } catch (err) {
    console.error(err.code === 'EEXIST' ? `${target} zaten var; üzerine yazılmadı.` : err.message);
    process.exit(1);
  }
}
