import crypto from 'node:crypto';
import { test, expect, type APIRequestContext, type Browser, type Page } from '@playwright/test';
import { cancelSessionItems, seedCustomerExperienceScenario, cleanupCustomerScenario, mintDevAdminToken, type SeededCustomerScenario } from './e2e-catalog-seed';
import { establishWaiterSession, openTableDrawer, unlockOperations } from './waiter-e2e-helpers';

const ADMIN_URL = 'http://127.0.0.1:3003';

/**
 * Faz 14 kabul testleri: personel yönetimi gerçek yönetici onayına bağlanır; panel ve rapor gerçek satıştan beslenir.
 */
test.describe('Admin Panel E2E (Phase 14)', () => {
  let scenario: SeededCustomerScenario;

  test.beforeEach(async ({ request }) => {
    scenario = await seedCustomerExperienceScenario(request);
  });

  test.afterEach(async ({ request }) => {
    if (scenario) await cleanupCustomerScenario(request, scenario);
  });

  const bearer = (role?: string) => ({
    Authorization: `Bearer ${role ? mintDevAdminToken(scenario.tenantId, scenario.branchId, role) : scenario.adminToken}`,
  });

  async function openAdmin(browser: Browser, viewport?: { width: number; height: number }): Promise<Page> {
    const context = await browser.newContext(viewport ? { viewport } : undefined);
    await context.addCookies([
      { name: 'restaurant_access_token', value: scenario.adminToken, url: ADMIN_URL, httpOnly: true, sameSite: 'Lax' },
      { name: 'restaurant_csrf_token', value: crypto.randomBytes(24).toString('hex'), url: ADMIN_URL, httpOnly: false, sameSite: 'Strict' },
    ]);
    const page = await context.newPage();
    await page.goto(ADMIN_URL);
    const switcher = page.getByTestId('branch-switcher');
    await expect(page.getByText('Genel Bakış')).toBeVisible({ timeout: 20000 });
    if (await switcher.isVisible()) await switcher.selectOption(scenario.branchId);
    return page;
  }

  async function orderDrinks(request: APIRequestContext) {
    const url = `/api/v1/floor/branches/${scenario.branchId}/sessions/${scenario.sessionId}`;
    const menu = await (await request.get(`/api/v1/catalog/branches/${scenario.branchId}/runtime-menu`, { headers: bearer() })).json();
    const created = await request.post(`${url}/orders`, {
      headers: { ...bearer(), 'Idempotency-Key': `admin-${crypto.randomUUID()}` },
      data: {
        items: [{ menuItemId: scenario.itemDrinkId, quantity: 2, clientExpectedUnitPriceMinorUnits: 3000 }],
        clientPricingPolicyFingerprint: menu.pricingPolicyFingerprint, clientExpectedTotalMinorUnits: 6000,
      },
    });
    expect(created.status(), await created.text()).toBe(201);
    return created.json();
  }

  async function settle(request: APIRequestContext, order: { id: string; items: { id: string }[] }) {
    const url = `/api/v1/floor/branches/${scenario.branchId}/sessions/${scenario.sessionId}`;
    const kds = `/api/v1/kds/branches/${scenario.branchId}/tickets`;
    let ticket = (await (await request.get(`${kds}?queue=bar`, { headers: bearer('Bar') })).json()).tickets.find((t: { orderId: string }) => t.orderId === order.id);
    for (const action of ['acknowledge', 'ready']) {
      ticket = await (await request.post(`${kds}/${ticket.id}/${action}`, { headers: { ...bearer('Bar'), 'If-Match': `"${ticket.concurrencyToken}"` }, data: {} })).json();
    }
    expect((await request.post(`${url}/orders/${order.id}/items/${order.items[0]!.id}/serve`, { headers: bearer('Waiter') })).status()).toBe(200);
    const token = async () => (await (await request.get(url, { headers: bearer() })).json()).concurrencyToken;
    const send = async (path: string, data: object, headers: Record<string, string>) => {
      const res = await request.post(`${url}/${path}`, { headers: { ...bearer(), ...headers }, data });
      expect(res.status(), await res.text()).toBe(200);
    };
    let current = await token();
    await send('request-bill', { concurrencyToken: current }, { 'If-Match': `"${current}"` });
    await send('bill/payments', { method: 'Cash', amountMinorUnits: 6000 }, { 'Idempotency-Key': crypto.randomUUID() });
    current = await token();
    await send('close', { concurrencyToken: current }, { 'If-Match': `"${current}"` });
  }

  test('A manager invited with a PIN can approve a void chosen by name', async ({ browser, request }) => {
    test.setTimeout(90_000);
    const name = `Müdür ${scenario.tableNumber}`;
    const email = `mudur-${crypto.randomUUID()}@example.test`;
    const admin = await openAdmin(browser);
    await admin.getByTestId('sidebar-item-staff').click();
    await admin.getByRole('button', { name: 'Personel Davet Et' }).click();
    await admin.getByLabel('E-posta', { exact: true }).fill(email);
    await admin.getByLabel('Görünen ad').fill(name);
    await admin.getByLabel('Rol', { exact: true }).selectOption({ label: 'Şube Müdürü' });
    await admin.getByRole('button', { name: 'Davet Gönder' }).click();
    const card = admin.getByRole('article', { name });
    await expect(card).toContainText('Davet bekliyor', { timeout: 15000 });
    await card.getByRole('button', { name: 'PIN Belirle' }).click();
    await admin.getByLabel('Yeni PIN', { exact: true }).fill('7391');
    await admin.getByLabel('Yeni PIN (tekrar)').fill('7391');
    await admin.getByRole('button', { name: "PIN'i Kaydet" }).click();
    await expect(card).toContainText('PIN tanımlı', { timeout: 15000 });

    // Ürün hazırlığa alınır; garson iptal için müdürü listeden adıyla seçer.
    const order = await orderDrinks(request);
    const kds = `/api/v1/kds/branches/${scenario.branchId}/tickets`;
    const ticket = (await (await request.get(`${kds}?queue=bar`, { headers: bearer('Bar') })).json()).tickets.find((t: { orderId: string }) => t.orderId === order.id);
    expect((await request.post(`${kds}/${ticket.id}/acknowledge`, { headers: { ...bearer('Bar'), 'If-Match': `"${ticket.concurrencyToken}"` }, data: {} })).status()).toBe(200);

    const waiterContext = await browser.newContext();
    const waiter = await waiterContext.newPage();
    await establishWaiterSession(waiter, scenario);
    await unlockOperations(waiter);
    const drawer = await openTableDrawer(waiter, scenario.tableNumber);
    await drawer.getByRole('button', { name: /İptal Et$/ }).click();
    const modal = waiter.getByRole('dialog', { name: /Yönetici Kalem İptali/ });
    await modal.getByLabel(/Onay Verecek Müdür/).selectOption({ label: name });
    await modal.getByLabel(/4 Haneli PIN/).fill('7391');
    await modal.getByRole('button', { name: 'Kalemi İptal Et' }).click();
    await expect(modal).toBeHidden({ timeout: 10000 });
    const current = await (await request.get(`/api/v1/floor/branches/${scenario.branchId}/sessions/${scenario.sessionId}/orders/${order.id}`, { headers: bearer() })).json();
    expect(current.items[0].status).toBe('Cancelled');

    // Paylaşılan şubede PIN'li müdür bırakılmaz.
    await card.getByRole('button', { name: 'Erişimi Kapat' }).click();
    await admin.getByRole('button', { name: 'İşten ayrıldı, kapat' }).click();
    await expect(card).toContainText('Kapalı', { timeout: 15000 });
    await cancelSessionItems(request, scenario, scenario.sessionId);
    await Promise.all([admin.context().close(), waiterContext.close()]);
  });

  test('A closed table appears on the dashboard and in the sales report, also at 375px', async ({ browser, request }) => {
    test.setTimeout(90_000);
    const url = `/api/v1/reports/branches/${scenario.branchId}/dashboard`;
    const before = (await (await request.get(url, { headers: bearer() })).json()).today;
    await settle(request, await orderDrinks(request));
    const after = (await (await request.get(url, { headers: bearer() })).json()).today;
    // Gece yarısı geçilirse iki okuma farklı güne aittir.
    if (after.from === before.from) expect(after.totalSalesMinorUnits - before.totalSalesMinorUnits).toBe(6000);

    const admin = await openAdmin(browser);
    const expected = new Intl.NumberFormat('tr-TR', { style: 'currency', currency: 'TRY' }).format(after.totalSalesMinorUnits / 100);
    await expect(admin.getByText('Bugünkü satış')).toBeVisible({ timeout: 15000 });
    await expect(admin.getByText(expected).first()).toBeVisible();

    await admin.getByTestId('sidebar-item-reports').click();
    await expect(admin.getByRole('table', { name: 'Tahsilat' })).toBeVisible({ timeout: 15000 });
    await expect(admin.getByRole('table', { name: 'Şube karşılaştırması' })).toBeVisible();
    const [download] = await Promise.all([admin.waitForEvent('download'), admin.getByRole('button', { name: 'CSV olarak indir' }).click()]);
    expect(download.suggestedFilename()).toMatch(/^satis-raporu-.*\.csv$/);

    await admin.setViewportSize({ width: 375, height: 720 });
    const overflow = await admin.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(2);
    await admin.context().close();
  });
});
