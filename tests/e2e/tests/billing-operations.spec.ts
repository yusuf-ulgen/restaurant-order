import { test, expect, type APIRequestContext, type Browser, type Page } from '@playwright/test';
import { seedCustomerExperienceScenario, cleanupCustomerScenario, mintDevAdminToken, type SeededCustomerScenario } from './e2e-catalog-seed';
import { enterCustomerSession } from './realtime-browser-helpers';
import { establishWaiterSession, openTableDrawer, unlockOperations } from './waiter-e2e-helpers';

/**
 * Faz 13 hesap kabul testleri: bölüşme, bahşiş, masa kapatma ve gün sonu; gerçek API, veritabanı, worker ve SignalR ile.
 */
test.describe('Billing & Day Closing E2E (Phase 13)', () => {
  let scenario: SeededCustomerScenario;

  test.beforeEach(async ({ request }) => {
    scenario = await seedCustomerExperienceScenario(request);
    await enableFeatures(request, { Tips: true, SplitBilling: true });
  });

  test.afterEach(async ({ request }) => {
    if (scenario) await cleanupCustomerScenario(request, scenario);
  });

  const bearer = (role?: string) => ({
    Authorization: `Bearer ${role ? mintDevAdminToken(scenario.tenantId, scenario.branchId, role) : scenario.adminToken}`,
  });

  async function enableFeatures(request: APIRequestContext, overrides: Record<string, boolean>) {
    const url = `/api/v1/restaurant-config/branches/${scenario.branchId}/features/override`;
    const current = await request.get(url, { headers: bearer() });
    expect(current.status(), await current.text()).toBe(200);
    const { concurrencyToken } = await current.json();
    const res = await request.put(url, { headers: { ...bearer(), 'If-Match': `"${concurrencyToken}"` }, data: { flags: overrides, concurrencyToken } });
    expect(res.status(), await res.text()).toBe(200);
  }

  /** İki Ayran sipariş eder; istenirse bar ve garson uçlarıyla servis edilmiş duruma getirir. */
  async function orderDrinks(request: APIRequestContext, served: boolean) {
    const floor = `/api/v1/floor/branches/${scenario.branchId}/sessions/${scenario.sessionId}/orders`;
    const menu = await (await request.get(`/api/v1/catalog/branches/${scenario.branchId}/runtime-menu`, { headers: bearer() })).json();
    const created = await request.post(floor, {
      headers: { ...bearer(), 'Idempotency-Key': `bill-${crypto.randomUUID()}` },
      data: {
        items: [{ menuItemId: scenario.itemDrinkId, quantity: 2, clientExpectedUnitPriceMinorUnits: 3000 }],
        clientPricingPolicyFingerprint: menu.pricingPolicyFingerprint,
        clientExpectedTotalMinorUnits: 6000,
      },
    });
    expect(created.status(), await created.text()).toBe(201);
    if (!served) return;

    const order = await created.json();
    const kds = `/api/v1/kds/branches/${scenario.branchId}/tickets`;
    const board = await (await request.get(`${kds}?queue=bar`, { headers: bearer('Bar') })).json();
    let ticket = board.tickets.find((t: { orderId: string }) => t.orderId === order.id);
    for (const action of ['acknowledge', 'ready']) {
      const res = await request.post(`${kds}/${ticket.id}/${action}`, { headers: { ...bearer('Bar'), 'If-Match': `"${ticket.concurrencyToken}"` }, data: {} });
      expect(res.status(), await res.text()).toBe(200);
      ticket = await res.json();
    }
    const serve = await request.post(`${floor}/${order.id}/items/${order.items[0].id}/serve`, { headers: bearer('Waiter') });
    expect(serve.status(), await serve.text()).toBe(200);
  }

  async function openOperations(browser: Browser, role: 'Waiter' | 'Cashier' | 'BranchManager', viewport?: { width: number; height: number }): Promise<Page> {
    const context = await browser.newContext(viewport ? { viewport } : undefined);
    const page = await context.newPage();
    await establishWaiterSession(page, scenario, { role, terminalName: `${role} Kasa` });
    await unlockOperations(page);
    return page;
  }

  test('A split bill is paid by card and cash, followed live, closed and reported', async ({ page, browser, request }) => {
    test.setTimeout(120_000);
    await enterCustomerSession(page, scenario);
    await orderDrinks(request, true);

    // Garson hesabı ister, QR ile açılmış masayı üstlenir ve bir ürünün kart ödemesini bahşişle alır.
    const waiter = await openOperations(browser, 'Waiter');
    const drawer = await openTableDrawer(waiter, scenario.tableNumber);
    await drawer.getByRole('button', { name: 'Hesap İste' }).click();
    const bill = drawer.getByRole('region', { name: 'Hesap' });
    await bill.getByRole('button', { name: /masayı üstlen/ }).click();
    await expect(bill.getByRole('button', { name: 'Kart (POS cihazı)' })).toBeVisible({ timeout: 10000 });
    await expect(bill.getByRole('button', { name: 'Nakit' })).toBeHidden();

    await page.getByTestId('view-bill-btn').click();
    const customerBill = page.getByTestId('customer-bill');
    await expect(customerBill).toContainText('2× ', { timeout: 10000 });
    await expect(customerBill).not.toContainText('Ödenen');

    await bill.getByLabel('Ödenecek kısım').selectOption({ label: 'Ürüne göre' });
    await bill.getByRole('button', { name: /artır$/ }).click();
    await bill.getByRole('button', { name: '%10' }).click();
    await bill.getByLabel(/Slip/).fill('SLIP 42');
    await bill.getByRole('button', { name: /33,00.*tahsil edildi/ }).click();
    await expect(bill).toContainText('Kısmen ödendi', { timeout: 10000 });
    await expect(bill).toContainText('SLIP 42');

    // Müşterinin açık hesap ekranı kendiliğinden güncellenir.
    await expect(customerBill).toContainText('Ödenen', { timeout: 15000 });

    // Kasiyer kalan tutarı nakit alır ve masayı kapatır; garsonun ekranı canlı izler.
    const cashier = await openOperations(browser, 'Cashier');
    const cashDrawer = await openTableDrawer(cashier, scenario.tableNumber);
    const cashBill = cashDrawer.getByRole('region', { name: 'Hesap' });
    await cashBill.getByLabel(/Alınan nakit/).fill('50');
    await expect(cashBill).toContainText('Para üstü: ₺20,00');
    await cashBill.getByRole('button', { name: /30,00.*tahsil edildi/ }).click();
    await expect(bill.getByRole('button', { name: 'Masayı Kapat' })).toBeEnabled({ timeout: 15000 });
    await cashBill.getByRole('button', { name: 'Masayı Kapat' }).click();
    await expect(cashDrawer).toBeHidden({ timeout: 10000 });
    await expect(page.getByTestId('customer-active-session')).toBeHidden({ timeout: 15000 });

    // Müdür günü kapatır; rapor geçmiş kapanışlara eklenir.
    const manager = await openOperations(browser, 'BranchManager');
    await manager.getByRole('button', { name: 'Gün Sonu' }).click();
    const day = manager.getByRole('dialog', { name: 'Gün Sonu' });
    await day.getByLabel('Sayılan nakit').fill('30');
    await day.getByRole('button', { name: 'Kontrol Et ve Kapat' }).click();
    await day.getByRole('button', { name: 'Günü Kapat' }).click();
    await expect(day.getByText('Raporlanacak işlem yok.')).toBeVisible({ timeout: 15000 });
    const [latest] = await (await request.get(`/api/v1/billing/branches/${scenario.branchId}/day-closings?limit=1`, { headers: bearer() })).json();
    expect(latest.report.totalSalesMinorUnits).toBeGreaterThanOrEqual(6000);
    await expect(day.getByText(`Z-${latest.sequenceNumber}`, { exact: true })).toBeVisible();

    await Promise.all([waiter.context().close(), cashier.context().close(), manager.context().close()]);
  });

  test('A table with debt or unserved items stays open, and the bill fits a 320px screen', async ({ browser, request }) => {
    await orderDrinks(request, false);
    const cashier = await openOperations(browser, 'Cashier', { width: 320, height: 640 });
    const drawer = await openTableDrawer(cashier, scenario.tableNumber);
    await drawer.getByRole('button', { name: 'Hesap İste' }).click();
    const bill = drawer.getByRole('region', { name: 'Hesap' });
    await expect(bill.getByRole('button', { name: /60,00.*tahsil edildi/ })).toBeVisible({ timeout: 10000 });
    await expect(bill.getByRole('button', { name: 'Masayı Kapat' })).toBeHidden();

    const session = `/api/v1/floor/branches/${scenario.branchId}/sessions/${scenario.sessionId}`;
    const { concurrencyToken } = await (await request.get(session, { headers: bearer() })).json();
    const close = await request.post(`${session}/close`, { headers: { ...bearer(), 'If-Match': `"${concurrencyToken}"` }, data: { concurrencyToken } });
    expect(close.status()).toBe(409);

    await bill.getByRole('button', { name: /60,00.*tahsil edildi/ }).click();
    await expect(bill).toContainText('1 ürün henüz servis edilmedi', { timeout: 10000 });
    await expect(bill.getByRole('button', { name: 'Masayı Kapat' })).toBeDisabled();
    const overflow = await drawer.evaluate((el) => Math.max(el.scrollWidth - el.clientWidth, document.documentElement.scrollWidth - document.documentElement.clientWidth));
    expect(overflow).toBeLessThanOrEqual(2);
    await cashier.context().close();
  });
});
