import { test, expect, type Browser, type Page } from '@playwright/test';
import { seedCustomerExperienceScenario, cleanupCustomerScenario, type SeededCustomerScenario } from './e2e-catalog-seed';
import { enterCustomerSession } from './realtime-browser-helpers';
import { enterPin, establishWaiterSession, OPERATIONS_URL, unlockOperations, VALID_PIN } from './waiter-e2e-helpers';

/**
 * Faz 11 KDS kabul testleri: her ekran ayrı tarayıcı bağlamında, gerçek API, veritabanı, worker ve SignalR ile çalışır.
 */
test.describe('Kitchen & Bar KDS E2E (Phase 11)', () => {
  let scenario: SeededCustomerScenario;

  test.beforeEach(async ({ request }) => {
    scenario = await seedCustomerExperienceScenario(request);
  });

  test.afterEach(async ({ request }) => {
    if (scenario) await cleanupCustomerScenario(request, scenario);
  });

  async function openKds(browser: Browser, role: 'Kitchen' | 'Bar', viewport?: { width: number; height: number }): Promise<Page> {
    const context = await browser.newContext(viewport ? { viewport } : undefined);
    const page = await context.newPage();
    await establishWaiterSession(page, scenario, { role, terminalName: `${role} KDS` });
    await page.goto(OPERATIONS_URL);
    await enterPin(page, VALID_PIN);
    await expect(page.getByRole('heading', { level: 1, name: role === 'Bar' ? 'Bar Ekranı' : 'Mutfak Ekranı' })).toBeVisible({ timeout: 15000 });
    return page;
  }

  const ticketCard = (page: Page) => page.getByRole('article', { name: new RegExp(`^Masa ${scenario.tableNumber}, `) });

  async function placeStaffOrder(request: import('@playwright/test').APIRequestContext, items: object[], total: number) {
    const menu = await (await request.get(`/api/v1/catalog/branches/${scenario.branchId}/runtime-menu`, {
      headers: { Authorization: `Bearer ${scenario.adminToken}` },
    })).json();
    const res = await request.post(`/api/v1/floor/branches/${scenario.branchId}/sessions/${scenario.sessionId}/orders`, {
      headers: { Authorization: `Bearer ${scenario.adminToken}`, 'Idempotency-Key': `kds-${crypto.randomUUID()}` },
      data: { items, clientPricingPolicyFingerprint: menu.pricingPolicyFingerprint, clientExpectedTotalMinorUnits: total },
    });
    expect(res.status(), await res.text()).toBe(201);
    return res.json();
  }

  test('QR order reaches kitchen and bar live, is prepared separately and served by the waiter', async ({ page, browser, request }) => {
    test.setTimeout(90_000);
    const kitchen = await openKds(browser, 'Kitchen');
    const bar = await openKds(browser, 'Bar');

    // Müşteri gerçek arayüzden bir yiyecek ve bir içecek sipariş eder.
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

    // Fişler sayfa yenilenmeden ve yalnızca ilgili istasyona düşer.
    const kitchenTicket = ticketCard(kitchen);
    const barTicket = ticketCard(bar);
    await expect(kitchenTicket).toContainText('1x Gourmet Burger', { timeout: 15000 });
    await expect(kitchenTicket).not.toContainText('Ayran');
    await expect(barTicket).toContainText('1x Ayran', { timeout: 15000 });
    await expect(barTicket).not.toContainText('Gourmet Burger');

    // İki istasyon aynı siparişi birbirini engellemeden ilerletir.
    await Promise.all([
      kitchenTicket.getByRole('button', { name: 'Hazırlığa Al' }).click(),
      barTicket.getByRole('button', { name: 'Hazırlığa Al' }).click(),
    ]);
    await expect(kitchenTicket.getByRole('button', { name: 'Gourmet Burger Hazır' })).toBeVisible({ timeout: 10000 });
    await barTicket.getByRole('button', { name: 'Fişi Tamamla' }).click();
    await expect(barTicket).toBeHidden({ timeout: 10000 });
    await expect(bar.getByRole('alert')).toBeHidden();

    // Garson hazır içeceği görür ve servis eder; yemek hâlâ hazırlıktadır.
    const waiterContext = await browser.newContext();
    const waiter = await waiterContext.newPage();
    await establishWaiterSession(waiter, scenario);
    await unlockOperations(waiter);
    await waiter.getByTestId('operations-calls-drawer-toggle').click();
    await waiter.getByRole('button', { name: /Hazır Ürünler/ }).click();
    const readyCard = (name: string) =>
      waiter.locator('[data-testid^="ready-item-card-"]').filter({ hasText: scenario.tableNumber }).filter({ hasText: name });
    await expect(readyCard('Ayran')).toBeVisible({ timeout: 15000 });
    await expect(readyCard('Gourmet Burger')).toBeHidden();
    await readyCard('Ayran').getByRole('button', { name: 'Servis Edildi' }).click();
    await expect(readyCard('Ayran')).toBeHidden({ timeout: 10000 });

    // Mutfak bitirince garson ekranı açıkken güncellenir.
    await kitchenTicket.getByRole('button', { name: 'Gourmet Burger Hazır' }).click();
    await expect(kitchenTicket).toBeHidden({ timeout: 10000 });
    await expect(readyCard('Gourmet Burger')).toBeVisible({ timeout: 15000 });
    await readyCard('Gourmet Burger').getByRole('button', { name: 'Servis Edildi' }).click();
    await expect(readyCard('Gourmet Burger')).toBeHidden({ timeout: 10000 });

    // Sunucu doğrulaması: iki kalem de servis edildi ve sipariş durumu bundan türedi.
    const orders = await (await request.get(
      `/api/v1/floor/branches/${scenario.branchId}/sessions/${scenario.sessionId}/orders`,
      { headers: { Authorization: `Bearer ${scenario.adminToken}` } }
    )).json();
    expect(orders).toHaveLength(1);
    expect(orders[0].status).toBe('Served');

    await Promise.all([kitchen.context().close(), bar.context().close(), waiterContext.close()]);
  });

  test('Completed ticket can be recalled, and a cancelled item disappears from the queue live', async ({ browser, request }) => {
    const drink = { menuItemId: scenario.itemDrinkId, quantity: 1, clientExpectedUnitPriceMinorUnits: 3000 };
    const order = await placeStaffOrder(request, [{ ...drink, customerNote: 'Tuzsuz olsun' }], 3000);
    const bar = await openKds(browser, 'Bar');
    const ticket = ticketCard(bar);
    await expect(ticket).toContainText('Not: Tuzsuz olsun', { timeout: 15000 });

    await ticket.getByRole('button', { name: 'Hazırlığa Al' }).click();
    await ticket.getByRole('button', { name: 'Fişi Tamamla' }).click();
    await expect(ticket).toBeHidden({ timeout: 10000 });

    await bar.getByRole('button', { name: 'Geri Çağır' }).click();
    const completed = bar.locator('[data-testid^="kds-completed-"]').filter({ hasText: scenario.tableNumber });
    await completed.getByRole('button', { name: 'Fişi Geri Çağır' }).click();
    await bar.getByRole('dialog').getByRole('button', { name: 'Kapat' }).click();
    await expect(ticket).toContainText('Geri çağrıldı ×1', { timeout: 10000 });

    // Yönetici iptali, açık bar ekranına canlı yansır.
    const current = await (await request.get(
      `/api/v1/floor/branches/${scenario.branchId}/sessions/${scenario.sessionId}/orders/${order.id}`,
      { headers: { Authorization: `Bearer ${scenario.adminToken}` } }
    )).json();
    const cancel = await request.post(
      `/api/v1/floor/branches/${scenario.branchId}/sessions/${scenario.sessionId}/orders/${order.id}/items/${order.items[0].id}/cancel`,
      { headers: { Authorization: `Bearer ${scenario.adminToken}`, 'If-Match': `"${current.concurrencyToken}"` }, data: { reason: 'Zayiat' } }
    );
    expect(cancel.status(), await cancel.text()).toBe(200);
    await expect(ticket).toBeHidden({ timeout: 15000 });
    await bar.context().close();
  });

  test('Quick 86 from the bar screen removes the drink from the live menu and can be reverted', async ({ browser, request }) => {
    const bar = await openKds(browser, 'Bar');
    const isAvailable = async () => {
      const menu = await (await request.get(`/api/v1/catalog/branches/${scenario.branchId}/runtime-menu`, {
        headers: { Authorization: `Bearer ${scenario.adminToken}` },
      })).json();
      return menu.menus
        .flatMap((m: { categories: { items: { id: string; isAvailable: boolean }[] }[] }) => m.categories)
        .flatMap((c: { items: { id: string; isAvailable: boolean }[] }) => c.items)
        .find((i: { id: string }) => i.id === scenario.itemDrinkId).isAvailable;
    };

    await bar.getByRole('button', { name: 'Stok (86)' }).click();
    const panel = bar.getByRole('dialog', { name: 'Stok Durumu (86)' });
    // Ürün adı paylaşılan şubede tekrar edebilir; senaryonun kendi ürününün satırı adıyla bulunur.
    await panel.getByLabel('Ürün ara').fill(scenario.drinkName);
    await panel.getByRole('button', { name: `${scenario.drinkName}: Tükendi işaretle` }).click();
    await expect(panel.getByRole('button', { name: `${scenario.drinkName}: Satışa aç` })).toBeVisible({ timeout: 10000 });
    expect(await isAvailable()).toBe(false);

    await panel.getByRole('button', { name: `${scenario.drinkName}: Satışa aç` }).click();
    await expect(panel.getByRole('button', { name: `${scenario.drinkName}: Tükendi işaretle` })).toBeVisible({ timeout: 10000 });
    expect(await isAvailable()).toBe(true);
    await bar.context().close();
  });

  test('Kitchen screen works at 320px and cannot read the bar queue', async ({ browser, request }) => {
    await placeStaffOrder(request, [{ menuItemId: scenario.itemDrinkId, quantity: 1, clientExpectedUnitPriceMinorUnits: 3000 }], 3000);
    const kitchen = await openKds(browser, 'Kitchen', { width: 320, height: 640 });
    await expect(kitchen.getByTestId('operations-calls-drawer-toggle')).toBeHidden();

    const overflow = await kitchen.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(2);

    const bar = await kitchen.request.get(`${OPERATIONS_URL}/api/v1/kds/branches/${scenario.branchId}/tickets?queue=bar`);
    expect(bar.status()).toBe(403);
    const own = await kitchen.request.get(`${OPERATIONS_URL}/api/v1/kds/branches/${scenario.branchId}/tickets?queue=kitchen`);
    expect(own.status()).toBe(200);
    await kitchen.context().close();
  });
});
