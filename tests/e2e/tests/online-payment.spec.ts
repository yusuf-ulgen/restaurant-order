import { test, expect, type APIRequestContext, type Page } from '@playwright/test';
import { cancelSessionItems, cleanupCustomerScenario, mintDevAdminToken, seedCustomerExperienceScenario, type SeededCustomerScenario } from './e2e-catalog-seed';
import { enterCustomerSession } from './realtime-browser-helpers';
import { establishWaiterSession, openTableDrawer, unlockOperations } from './waiter-e2e-helpers';

/**
 * Faz 16 kabul testi: müşteri hesabını telefondan öder, reddedilen kart para yazmaz, personel ödemeyi görür ve karta
 * iade eder. Ödeme kuruluşunun yerine `fake-iyzico.mjs` çalışır.
 */
test.describe('Online Payment E2E (Phase 16)', () => {
  let scenario: SeededCustomerScenario;

  const bearer = (role?: string) => ({
    Authorization: `Bearer ${role ? mintDevAdminToken(scenario.tenantId, scenario.branchId, role) : scenario.adminToken}`,
  });

  async function setFeatures(request: APIRequestContext, flags: Record<string, boolean>) {
    const url = `/api/v1/restaurant-config/branches/${scenario.branchId}/features/override`;
    const { concurrencyToken } = await (await request.get(url, { headers: bearer() })).json();
    const res = await request.put(url, { headers: { ...bearer(), 'If-Match': `"${concurrencyToken}"` }, data: { flags, concurrencyToken } });
    expect(res.status(), await res.text()).toBe(200);
  }

  test.beforeEach(async ({ request }) => {
    scenario = await seedCustomerExperienceScenario(request);
    await setFeatures(request, { OnlinePayments: true, Tips: true, SplitBilling: true });
    const current = await (await request.get('/api/v1/payments/account', { headers: bearer() })).json();
    if (!current.isConfigured) {
      const saved = await request.put('/api/v1/payments/account', {
        headers: bearer(), data: { apiKey: 'sandbox-e2e-api-key', secretKey: 'sandbox-e2e-secret-key', billingAddress: 'Deneme Cad. No:1', billingCity: 'İstanbul' },
      });
      expect(saved.status(), await saved.text()).toBe(200);
    }
  });

  test.afterEach(async ({ request }) => {
    if (!scenario) return;
    await setFeatures(request, {});
    await cancelSessionItems(request, scenario, scenario.sessionId).catch(() => undefined);
    await cleanupCustomerScenario(request, scenario);
  });

  async function orderAndRequestBill(request: APIRequestContext) {
    const url = `/api/v1/floor/branches/${scenario.branchId}/sessions/${scenario.sessionId}`;
    const menu = await (await request.get(`/api/v1/catalog/branches/${scenario.branchId}/runtime-menu`, { headers: bearer() })).json();
    const created = await request.post(`${url}/orders`, {
      headers: { ...bearer(), 'Idempotency-Key': `online-${crypto.randomUUID()}` },
      data: {
        items: [{ menuItemId: scenario.itemDrinkId, quantity: 2, clientExpectedUnitPriceMinorUnits: 3000 }],
        clientPricingPolicyFingerprint: menu.pricingPolicyFingerprint, clientExpectedTotalMinorUnits: 6000,
      },
    });
    expect(created.status(), await created.text()).toBe(201);
    const { concurrencyToken } = await (await request.get(url, { headers: bearer() })).json();
    const bill = await request.post(`${url}/request-bill`, { headers: { ...bearer(), 'If-Match': `"${concurrencyToken}"` }, data: { concurrencyToken } });
    expect(bill.status(), await bill.text()).toBe(200);
  }

  async function openPaymentPage(page: Page, amount: string) {
    await page.getByLabel('Ödemek istediğiniz tutar').fill(amount);
    await page.getByRole('button', { name: '%10' }).click();
    await page.getByLabel('Ad', { exact: false }).first().fill('Ayşe');
    await page.getByLabel('Soyad').fill('Yılmaz');
    await page.getByLabel('E-posta').fill('ayse@example.test');
    await page.getByLabel('Telefon').fill('0532 000 00 00');
    await page.getByRole('button', { name: /Öde$/ }).click();
    await expect(page.getByRole('heading', { name: 'Deneme ödeme sayfası' })).toBeVisible({ timeout: 15_000 });
  }

  test('A guest pays by phone, the staff sees it live and refunds it to the card', async ({ page, browser, request }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 375, height: 760 });
    await enterCustomerSession(page, scenario);
    await orderAndRequestBill(request);
    await page.getByTestId('view-bill-btn').click();

    await openPaymentPage(page, '40');
    await expect(page.locator('#price')).toHaveText('44.00 TRY');
    await page.getByRole('button', { name: 'Kartı reddet' }).click();
    await expect(page.getByTestId('payment-result')).toContainText('Kartınız onaylanmadı', { timeout: 20_000 });
    expect(page.url()).not.toContain('payment=');

    const waiterContext = await browser.newContext();
    const waiter = await waiterContext.newPage();
    await establishWaiterSession(waiter, scenario, { role: 'BranchManager', terminalName: 'Müdür Kasa' });
    await unlockOperations(waiter);
    const bill = (await openTableDrawer(waiter, scenario.tableNumber)).getByRole('region', { name: 'Hesap' });
    await expect(bill).toContainText('Ödenmedi');

    await openPaymentPage(page, '40');
    await page.getByRole('button', { name: 'Kartı onayla' }).click();
    await expect(page.getByTestId('payment-result')).toContainText('Ödemeniz alındı', { timeout: 20_000 });
    await expect(page.getByTestId('customer-bill')).toContainText('Ödenen');
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(2);

    const payment = bill.getByRole('list', { name: 'Ödemeler' }).getByRole('listitem');
    await expect(payment).toContainText('Çevrim içi kart', { timeout: 15_000 });
    await expect(payment).toContainText('bahşiş');
    await payment.getByRole('button', { name: 'İade' }).click();
    await bill.getByLabel(/Gerekçe/).fill('Yanlış masa');
    await bill.getByRole('form', { name: 'İade' }).getByRole('button', { name: /İade/ }).click();
    await expect(payment).toContainText('iade', { timeout: 15_000 });
    await expect(bill).toContainText('Ödenmedi');
    await waiterContext.close();
  });
});
