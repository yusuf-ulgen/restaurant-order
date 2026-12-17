import crypto from 'node:crypto';
import { test, expect, type Browser, type Page } from '@playwright/test';
import { seedCustomerExperienceScenario, cleanupCustomerScenario, type SeededCustomerScenario } from './e2e-catalog-seed';
import { enterCustomerSession } from './realtime-browser-helpers';
import { enterPin, establishWaiterSession, openTableDrawer, OPERATIONS_URL, unlockOperations, VALID_PIN } from './waiter-e2e-helpers';

const ADMIN_URL = 'http://127.0.0.1:3003';

/**
 * Faz 17 kabul testi: tek bir yemeğin bütün yolculuğu, hiçbir adım API ile kısaltılmadan. Müşteri, mutfak, bar, garson,
 * kasa ve yönetici ekranları aynı anda açıktır; her ekran diğerinin yaptığını sayfa yenilenmeden görür.
 */
test.describe('Meal lifecycle across every app (Phase 17)', () => {
  let scenario: SeededCustomerScenario;

  test.beforeEach(async ({ request }) => {
    scenario = await seedCustomerExperienceScenario(request);
  });

  test.afterEach(async ({ request }) => {
    if (scenario) await cleanupCustomerScenario(request, scenario);
  });

  async function openKds(browser: Browser, role: 'Kitchen' | 'Bar'): Promise<Page> {
    const page = await (await browser.newContext()).newPage();
    await establishWaiterSession(page, scenario, { role, terminalName: `${role} Yolculuk` });
    await page.goto(OPERATIONS_URL);
    await enterPin(page, VALID_PIN);
    await expect(page.getByRole('heading', { level: 1, name: role === 'Bar' ? 'Bar Ekranı' : 'Mutfak Ekranı' })).toBeVisible({ timeout: 15000 });
    return page;
  }

  async function openOperations(browser: Browser, role: 'Waiter' | 'Cashier'): Promise<Page> {
    const page = await (await browser.newContext()).newPage();
    await establishWaiterSession(page, scenario, { role, terminalName: `${role} Yolculuk` });
    await unlockOperations(page);
    return page;
  }

  async function openAdmin(browser: Browser): Promise<Page> {
    const context = await browser.newContext();
    await context.addCookies([
      { name: 'restaurant_access_token', value: scenario.adminToken, url: ADMIN_URL, httpOnly: true, sameSite: 'Lax' },
      { name: 'restaurant_csrf_token', value: crypto.randomBytes(24).toString('hex'), url: ADMIN_URL, httpOnly: false, sameSite: 'Strict' },
    ]);
    const page = await context.newPage();
    await page.goto(ADMIN_URL);
    await expect(page.getByText('Genel Bakış')).toBeVisible({ timeout: 20000 });
    const switcher = page.getByTestId('branch-switcher');
    if (await switcher.isVisible()) await switcher.selectOption(scenario.branchId);
    return page;
  }

  test('A meal goes from the QR code to the sales report without a page reload', async ({ page, browser, request }) => {
    test.setTimeout(150_000);
    const dashboard = async () => (await (await request.get(`/api/v1/reports/branches/${scenario.branchId}/dashboard`, { headers: { Authorization: `Bearer ${scenario.adminToken}` } })).json()).today;
    const before = await dashboard();
    const [kitchen, bar, waiter] = [await openKds(browser, 'Kitchen'), await openKds(browser, 'Bar'), await openOperations(browser, 'Waiter')];

    // Müşteri QR ile girer, bir yemek ve bir içecek sipariş eder.
    await enterCustomerSession(page, scenario);
    await page.getByTestId('bottom-nav-menu-btn').click();
    for (const itemId of [scenario.itemBurgerId, scenario.itemDrinkId]) {
      await page.getByTestId(`menu-item-card-${itemId}`).click();
      await page.getByTestId('add-to-cart-cta-btn').click();
      await expect(page.getByTestId('add-to-cart-cta-btn')).toBeHidden();
    }
    await page.getByTestId('bottom-nav-cart-btn').click();
    await page.getByTestId('submit-order-cta-btn').click();
    await page.getByTestId('confirm-and-submit-order-btn').click();
    await expect(page.getByTestId('order-success-sheet')).toBeVisible({ timeout: 10000 });

    // Mutfak ve bar kendi fişini hazırlar, garson servis eder.
    const ticket = (kds: Page) => kds.getByRole('article', { name: new RegExp(`^Masa ${scenario.tableNumber}, `) });
    for (const kds of [kitchen, bar]) {
      await ticket(kds).getByRole('button', { name: 'Hazırlığa Al' }).click({ timeout: 15000 });
      await ticket(kds).getByRole('button', { name: 'Fişi Tamamla' }).click({ timeout: 10000 });
      await expect(ticket(kds)).toBeHidden({ timeout: 10000 });
    }
    await waiter.getByTestId('operations-calls-drawer-toggle').click();
    await waiter.getByRole('button', { name: /Hazır Ürünler/ }).click();
    const ready = waiter.locator('[data-testid^="ready-item-card-"]').filter({ hasText: scenario.tableNumber });
    await expect(ready).toHaveCount(2, { timeout: 15000 });
    for (const name of ['Gourmet Burger', 'Ayran']) {
      await ready.filter({ hasText: name }).getByRole('button', { name: 'Servis Edildi' }).click();
      await expect(ready.filter({ hasText: name })).toBeHidden({ timeout: 10000 });
    }

    // Garson hesabı ister; müşteri hesabını telefonunda görür, kasiyer nakit alıp masayı kapatır.
    await waiter.keyboard.press('Escape');
    const drawer = await openTableDrawer(waiter, scenario.tableNumber);
    await drawer.getByRole('button', { name: 'Hesap İste' }).click();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('order-success-sheet')).toBeHidden();
    await page.getByTestId('bottom-nav-table-btn').click();
    await page.getByTestId('view-bill-btn').click({ timeout: 15000 });
    await expect(page.getByTestId('customer-bill')).toContainText('₺235,00', { timeout: 10000 });

    const cashier = await openOperations(browser, 'Cashier');
    const till = (await openTableDrawer(cashier, scenario.tableNumber)).getByRole('region', { name: 'Hesap' });
    await till.getByRole('button', { name: /235,00.*tahsil edildi/ }).click();
    await expect(page.getByTestId('customer-bill')).toContainText('Ödenen', { timeout: 15000 });
    await till.getByRole('button', { name: 'Masayı Kapat' }).click();
    await expect(page.getByTestId('customer-active-session')).toBeHidden({ timeout: 15000 });

    // Satış yöneticinin panelinde görünür.
    const after = await dashboard();
    if (after.from === before.from) expect(after.totalSalesMinorUnits - before.totalSalesMinorUnits).toBe(23500);
    const admin = await openAdmin(browser);
    const total = new Intl.NumberFormat('tr-TR', { style: 'currency', currency: 'TRY' }).format(after.totalSalesMinorUnits / 100);
    await expect(admin.getByText(total).first()).toBeVisible({ timeout: 15000 });

    await Promise.all([kitchen, bar, waiter, cashier, admin].map((open) => open.context().close()));
  });
});
