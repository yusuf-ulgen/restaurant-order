import { test, expect } from '@playwright/test';
import {
  seedCustomerExperienceScenario,
  cleanupCustomerScenario,
  type SeededCustomerScenario,
} from './e2e-catalog-seed';
import {
  OPERATIONS_URL,
  VALID_PIN,
  createCustomerServiceRequest,
  enterPin,
  establishWaiterSession,
  fetchSession,
  openTableDrawer,
  tableCard,
  unlockOperations,
} from './waiter-e2e-helpers';

test.describe('Waiter & Operations Realtime & Flow E2E (Phase 10 Parts 1-4)', () => {
  let scenario: SeededCustomerScenario;

  test.beforeEach(async ({ request }) => {
    scenario = await seedCustomerExperienceScenario(request);
  });

  test.afterEach(async ({ request }) => {
    if (scenario) {
      await cleanupCustomerScenario(request, scenario);
    }
  });

  test('WAIT-01: Terminal PIN unlock, active operation shell and quick lock workflow', async ({ page }) => {
    await establishWaiterSession(page, scenario);
    await page.goto(OPERATIONS_URL);

    // Kilitli durum: PIN tuş takımı görünür, operasyon kabuğu görünmez.
    await expect(page.getByRole('heading', { name: 'Personel PIN Girişi' })).toBeVisible({ timeout: 15000 });
    await expect(page.getByTestId('operations-calls-drawer-toggle')).toBeHidden();

    await enterPin(page, VALID_PIN);

    // Kimliği doğrulanmış operasyon kabuğu ve terminal adı.
    await expect(page.getByRole('heading', { name: 'Garson & Operasyon' })).toBeVisible({ timeout: 15000 });
    await expect(page.getByText('Garson POS E2E, vardiya açık')).toBeVisible();
    await expect(tableCard(page, scenario.tableNumber)).toBeVisible({ timeout: 15000 });

    // "Kilitle" anında PIN ekranına döner ve korunan içerik ekrandan kalkar.
    await page.getByRole('button', { name: 'Kilitle' }).click();
    await expect(page.getByRole('heading', { name: 'Personel PIN Girişi' })).toBeVisible({ timeout: 5000 });
    await expect(tableCard(page, scenario.tableNumber)).toBeHidden();
  });

  test('WAIT-02 & WAIT-03: Derived table status, session detail drawer and service request acknowledgement', async ({
    page,
    request,
  }) => {
    const note = `E2E Garson Çağrısı ${scenario.tableNumber}`;
    await createCustomerServiceRequest(request, scenario, 'Waiter', note);

    await establishWaiterSession(page, scenario);
    await unlockOperations(page);

    // Aktif oturumlu, siparişsiz masa "Oturuldu" olarak türetilir.
    const card = tableCard(page, scenario.tableNumber);
    await expect(card).toBeVisible({ timeout: 15000 });
    await expect(card).toHaveAccessibleName(/Durum: Oturuldu/);

    // Masa araması yalnızca eşleşen masayı bırakır.
    await page.getByLabel('Masa arama').fill(scenario.tableNumber);
    await expect(page.getByLabel('Masa Listesi').getByRole('button')).toHaveCount(1);

    const drawer = await openTableDrawer(page, scenario.tableNumber);
    await expect(drawer.getByText(`"${note}"`)).toBeVisible({ timeout: 10000 });
    await expect(drawer.getByText('Durum: Open')).toBeVisible();

    await drawer.getByRole('button', { name: 'Kabul Et' }).click();
    await expect(drawer.getByText('Durum: Acknowledged')).toBeVisible({ timeout: 10000 });
    await expect(drawer.getByRole('button', { name: 'Kabul Et' })).toBeHidden();

    await drawer.getByRole('button', { name: 'Tamamla' }).click();
    await expect(drawer.getByText(`"${note}"`)).toBeHidden({ timeout: 10000 });
  });

  test('WAIT-05: Table transfer moves the active session to the selected free table', async ({ page, request }) => {
    const targetNumber = `TRF-${Math.floor(1000 + Math.random() * 9000)}`;
    const tableResp = await request.post(`/api/v1/floor/branches/${scenario.branchId}/tables`, {
      headers: { Authorization: `Bearer ${scenario.adminToken}`, 'Content-Type': 'application/json' },
      data: { diningAreaId: scenario.diningAreaId, tableNumber: targetNumber, name: `Hedef ${targetNumber}`, capacity: 4 },
    });
    expect(tableResp.status(), await tableResp.text()).toBeLessThan(300);
    const targetTable = await tableResp.json();

    await establishWaiterSession(page, scenario);
    await unlockOperations(page);

    const drawer = await openTableDrawer(page, scenario.tableNumber);
    await drawer.getByRole('button', { name: /Taşı \/ Birleştir/ }).click();

    const modal = page.getByRole('dialog', { name: 'Masa Taşıma / Birleştirme' });
    await expect(modal).toBeVisible({ timeout: 5000 });

    // Hedef seçilmeden onay butonu kapalıdır.
    const confirm = modal.getByRole('button', { name: 'Taşımayı Tamamla' });
    await expect(confirm).toBeDisabled();

    await modal.getByLabel('Hedef Boş Masa:').selectOption(targetTable.id);
    await expect(confirm).toBeEnabled();
    await confirm.click();
    await expect(modal).toBeHidden({ timeout: 10000 });

    // Sunucu doğrulaması: oturum hedef masaya taşındı ve hâlâ aktif.
    await expect
      .poll(async () => (await fetchSession(request, scenario)).tableId, { timeout: 10000 })
      .toBe(targetTable.id);
    expect((await fetchSession(request, scenario)).status).toBe('Active');

    // Arayüz: kaynak masa boşaldı, hedef masa dolu.
    await expect(tableCard(page, scenario.tableNumber)).toHaveAccessibleName(/Durum: Boş/, { timeout: 10000 });
    await expect(tableCard(page, targetNumber)).toHaveAccessibleName(/Durum: Oturuldu/, { timeout: 10000 });
  });

  test('WAIT-04 & WAIT-06: Fast staff order submission, authoritative total and pre-prep cancellation', async ({
    page,
    request,
  }) => {
    await establishWaiterSession(page, scenario);
    await unlockOperations(page);

    const drawer = await openTableDrawer(page, scenario.tableNumber);
    await drawer.getByRole('button', { name: /Yeni Sipariş Gir/ }).click();

    const orderDrawer = page.getByRole('dialog', { name: /Hızlı Sipariş/ });
    await expect(orderDrawer).toBeVisible({ timeout: 10000 });

    // Stokta olmayan (Quick-86) ürün seçilemez.
    await expect(orderDrawer.getByRole('button', { name: /Özel Şef Burgeri/ }).first()).toBeDisabled({ timeout: 10000 });

    await orderDrawer.getByRole('button', { name: /Gourmet Burger/ }).first().click();

    const customizer = page.getByRole('dialog', { name: 'Gourmet Burger' });
    await expect(customizer).toBeVisible({ timeout: 5000 });
    await customizer.getByRole('button', { name: /Çift Köfte/ }).click();
    await customizer.getByLabel('Kaşar').check();
    await customizer.getByRole('button', { name: /Sepete Ekle/ }).click();
    await expect(customizer).toBeHidden();

    const submit = orderDrawer.getByRole('button', { name: /Siparişi Onayla ve Gönder/ });
    await expect(submit).toBeEnabled();

    const orderResponsePromise = page.waitForResponse(
      (res) => res.request().method() === 'POST' && /\/sessions\/[^/]+\/orders$/.test(new URL(res.url()).pathname)
    );
    await submit.click();
    const orderResponse = await orderResponsePromise;
    expect(orderResponse.status(), await orderResponse.text()).toBeLessThan(300);
    expect(orderResponse.request().headers()['idempotency-key']).toBeTruthy();

    // Sunucu doğrulaması: tek sipariş, yetkili fiyat = Çift Köfte (250,00) + Kaşar (20,00).
    const ordersRes = await request.get(
      `/api/v1/floor/branches/${scenario.branchId}/sessions/${scenario.sessionId}/orders`,
      { headers: { Authorization: `Bearer ${scenario.adminToken}` } }
    );
    expect(ordersRes.status(), await ordersRes.text()).toBe(200);
    const orders = await ordersRes.json();
    expect(orders).toHaveLength(1);
    expect(orders[0].items).toHaveLength(1);
    expect(orders[0].items[0].itemName).toBe('Gourmet Burger');
    expect(orders[0].items[0].variantName).toBe('Çift Köfte');
    expect(orders[0].items[0].unitPriceMinorUnits).toBe(25000);
    expect(orders[0].items[0].modifierTotalMinorUnits).toBe(2000);
    expect(orders[0].items[0].lineTotalMinorUnits).toBe(27000);

    // Oturum detayı siparişi ve toplamı gösterir; masa "Sipariş Hazırlanıyor" olur.
    await expect(drawer.getByText('Tur #1')).toBeVisible({ timeout: 10000 });
    await expect(drawer.getByRole('region', { name: 'Sipariş Toplamı' })).toContainText('Sipariş toplamı');
    await expect(tableCard(page, scenario.tableNumber)).toHaveAccessibleName(/Durum: Sipariş Hazırlanıyor/, {
      timeout: 10000,
    });

    // Hazırlık öncesi kalem iptali gerekçe ile yapılır; yönetici PIN'i istenmez.
    await drawer.getByRole('button', { name: 'Gourmet Burger İptal Et' }).click();
    const cancelModal = page.getByRole('dialog', { name: 'Kalem İptali (Hazırlık Öncesi)' });
    await expect(cancelModal).toBeVisible({ timeout: 5000 });
    await expect(cancelModal.getByPlaceholder('••••')).toHaveCount(0);
    await cancelModal.getByLabel('İptal Gerekçesi:').selectOption('Müşteri vazgeçti');
    await cancelModal.getByRole('button', { name: 'Kalemi İptal Et' }).click();
    await expect(cancelModal).toBeHidden({ timeout: 10000 });

    await expect
      .poll(
        async () => {
          const res = await request.get(
            `/api/v1/floor/branches/${scenario.branchId}/sessions/${scenario.sessionId}/orders`,
            { headers: { Authorization: `Bearer ${scenario.adminToken}` } }
          );
          return (await res.json())[0].items[0].status;
        },
        { timeout: 10000 }
      )
      .toBe('Cancelled');
  });

  test('WAIT-07: Calls drawer lists the live service request and completes its lifecycle', async ({
    page,
    request,
  }) => {
    await establishWaiterSession(page, scenario);
    await unlockOperations(page);
    await expect(tableCard(page, scenario.tableNumber)).toBeVisible({ timeout: 15000 });

    const toggle = page.getByTestId('operations-calls-drawer-toggle');
    const initialLabel = (await toggle.textContent()) ?? '';
    const initialCount = Number(/\((\d+)\)/.exec(initialLabel)?.[1] ?? '0');

    // Çağrı, ekran açıkken oluşur: sayaç sayfa yenilenmeden otoriter kaynaktan artmalıdır.
    const note = `Soğuk su lütfen ${scenario.tableNumber}`;
    const created = await createCustomerServiceRequest(request, scenario, 'Water', note);
    await expect(toggle).toHaveText(new RegExp(`\\(${initialCount + 1}\\)`), { timeout: 15000 });

    await toggle.click();
    const callsDrawer = page.getByRole('dialog', { name: 'Aktif Çağrılar' });
    await expect(callsDrawer).toBeVisible({ timeout: 5000 });

    const card = callsDrawer.getByTestId(`service-request-card-${created.id}`);
    await expect(card).toBeVisible({ timeout: 10000 });
    await expect(card.getByText(note)).toBeVisible();
    await expect(card.getByText('Bekliyor')).toBeVisible();

    await card.getByRole('button', { name: 'Kabul Et' }).click();
    await expect(card.getByText('İşleme Alındı')).toBeVisible({ timeout: 10000 });
    await card.getByRole('button', { name: 'Tamamla' }).click();

    // Tamamlanan çağrı listeden kalkar ve sayaç otoriter kaynaktan eski değerine döner.
    await expect(card).toBeHidden({ timeout: 10000 });
    await expect(toggle).toHaveText(new RegExp(`\\(${initialCount}\\)`), { timeout: 15000 });
  });
});
