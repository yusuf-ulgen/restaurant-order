import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { test, expect, type Page } from '@playwright/test';

const PLATFORM_URL = 'http://127.0.0.1:3004';
const API_URL = process.env.VITE_API_URL || 'http://127.0.0.1:5000';
const EMAIL = 'platform-e2e@example.test';

/**
 * Faz 15 kabul testi. Hesap, üretimdeki gibi sunucu komutuyla açılır; işletme panelden kurulur, askıya alınır ve
 * kayıt denetim günlüğünde görülür.
 */
test.describe('Platform Admin E2E (Phase 15)', () => {
  const password = crypto.randomBytes(18).toString('base64url');

  test.beforeAll(() => {
    const apiDirectory = path.resolve(process.cwd(), '../../apps/api');
    const result = spawnSync('dotnet', ['run', '--project', apiDirectory, '--no-launch-profile', '--no-build', '--', 'provision-super-admin', EMAIL], {
      input: `${password}\n`, encoding: 'utf8', timeout: 60_000,
      env: {
        ...process.env, ASPNETCORE_ENVIRONMENT: 'Development', SUPER_ADMIN_EMAILS: EMAIL,
        DATABASE_URL: process.env.DATABASE_URL || 'Host=localhost;Port=5432;Database=restaurant_order_dev;Username=postgres;Password=postgres',
        REDIS_URL: process.env.REDIS_URL || 'localhost:6379',
      },
    });
    expect(result.status, `${result.stdout}\n${result.stderr}`).toBe(0);
  });

  async function signIn(page: Page) {
    await page.goto(PLATFORM_URL);
    await page.getByLabel('E-posta').fill(EMAIL);
    await page.getByLabel('Parola').fill(password);
    await page.getByRole('button', { name: 'Giriş yap' }).click();
    await expect(page.getByRole('heading', { name: 'İşletmeler' })).toBeVisible({ timeout: 20_000 });
  }

  test('A super admin opens, suspends and reactivates a tenant, and every step is audited', async ({ page, request }) => {
    test.setTimeout(90_000);
    const suffix = crypto.randomUUID().slice(0, 8);
    const name = `Deneme Lokantası ${suffix}`;
    const planName = `Plan ${suffix}`;
    await signIn(page);

    await page.getByRole('button', { name: 'Planlar ve gelir' }).click();
    await page.getByRole('button', { name: 'Yeni plan' }).click();
    await page.getByLabel('Plan adı').fill(planName);
    await page.getByLabel('Aylık ücret').fill('1500,50');
    await page.getByLabel('Çevrim içi ödeme komisyonu (%)').fill('2,5');
    await page.getByRole('button', { name: 'Planı kaydet' }).click();
    await expect(page.getByRole('table', { name: 'Abonelik planları' }).getByRole('row', { name: planName })).toContainText('%2,5');

    await page.getByRole('button', { name: 'İşletmeler' }).click();
    await page.getByRole('button', { name: 'Yeni işletme' }).click();
    await page.getByLabel('İşletme adı').fill(name);
    await expect(page.getByLabel('İşletme kodu')).toHaveValue(`deneme-lokantasi-${suffix}`);
    await page.getByLabel('Plan', { exact: true }).selectOption({ label: planName });
    await page.getByLabel('Yönetici e-postası').fill(`yonetici-${suffix}@example.test`);
    await page.getByRole('button', { name: 'İşletmeyi aç' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Yöneticiye davet gönderildi' })).toBeVisible({ timeout: 15_000 });

    await page.getByLabel('Ad veya kod').fill(suffix);
    await page.getByRole('button', { name: 'Ara', exact: true }).click();
    // İşletme tablosunda satır: durum, plan, şube ve açık masa hücreleri.
    const card = page.getByRole('table', { name: 'İşletmeler' }).getByRole('row', { name });
    await expect(card).toContainText(planName);
    await expect(card.getByRole('cell').nth(2)).toHaveText('1');
    await expect(card.getByRole('cell').nth(3)).toHaveText('0');
    await card.getByRole('button', { name: 'Askıya al' }).click();
    await page.getByLabel('Gerekçe').fill('Deneme gerekçesi');
    await page.getByRole('dialog').getByRole('button', { name: 'İşletmeyi askıya al' }).click();
    await expect(card).toContainText('Askıda', { timeout: 15_000 });
    await card.getByRole('button', { name: 'Yeniden aç' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'İşletmeyi yeniden aç' }).click();
    await expect(card).toContainText('Etkin', { timeout: 15_000 });

    await page.getByRole('button', { name: 'Denetim günlüğü' }).click();
    await page.getByLabel('Olay').selectOption({ label: 'İşletme askıya alındı' });
    const entry = page.getByRole('table', { name: 'Denetim kayıtları' }).getByRole('row').filter({ hasText: name });
    await expect(entry).toContainText(EMAIL);
    await expect(entry).toContainText('Deneme gerekçesi');

    await page.getByRole('button', { name: 'Sistem sağlığı' }).click();
    await expect(page.getByRole('table', { name: 'Kuyruklar' }).getByRole('row')).toHaveCount(5);

    // Dar ekranda hiçbir sayfa yana taşmaz.
    await page.setViewportSize({ width: 375, height: 720 });
    const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(await overflow()).toBeLessThanOrEqual(2);

    await page.getByRole('button', { name: 'Çıkış yap' }).click();
    await expect(page.getByRole('button', { name: 'Giriş yap' })).toBeVisible();
    expect((await request.get(`${API_URL}/api/v1/platform/tenants`)).status()).toBe(401);
  });
});
