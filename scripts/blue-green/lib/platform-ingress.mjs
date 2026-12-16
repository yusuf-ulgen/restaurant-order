/**
 * Süper Admin uygulamasının Nginx tanımı: upstream ve `platform.*` sunucusu birlikte.
 *
 * İkisi de nginx.conf yerine yuvaya göre üretilen dosyadadır. Böylece nginx.conf, canlı dosyada bulunmayan bir
 * upstream'e başvurmaz. Bu uygulamadan önceki sürümü taşıyan yuvaya dönülürken blok hiç yazılmaz; adı çözülemeyen
 * tek bir konteyner Nginx'in bütün yapılandırmasını reddettirir ve geri almayı durdururdu.
 */
export function platformIngress(color) {
  return [
    'upstream platform_web_backend {',
    `    server restaurant-order-platform-web-${color}:8080 max_fails=3 fail_timeout=10s;`,
    '    keepalive 32;',
    '}',
    '',
    '# Tüm işletmelere erişir: üretimde bu adı yalnızca yönetim ağına açın.',
    'server {',
    '    listen 80;',
    '    server_name platform.* platform.local;',
    '',
    '    location /api/ {',
    '        proxy_pass http://api_backend;',
    '    }',
    '',
    '    location / {',
    '        proxy_pass http://platform_web_backend;',
    '    }',
    '}',
    '',
  ];
}

export async function hasPlatformContainer(runner, color) {
  const result = await runner.run('docker', ['inspect', '--format', '{{.State.Status}}', `restaurant-order-platform-web-${color}`]);
  return result.success === true && result.stdout?.trim() === 'running';
}
