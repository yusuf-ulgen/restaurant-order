import { test, expect } from '@playwright/test';
import {
  mintDevAdminToken,
  seedCustomerExperienceScenario,
  cleanupCustomerScenario,
  type SeededCustomerScenario,
} from './e2e-catalog-seed';
import {
  OPERATIONS_URL,
  enterPin,
  establishWaiterSession,
  fetchSession,
  openTableDrawer,
  tableCard,
  unlockOperations,
} from './waiter-e2e-helpers';

test.describe('Waiter & Operations Acceptance & Security E2E (Phase 10 Part 5)', () => {
  let scenario: SeededCustomerScenario;

  test.beforeEach(async ({ request }) => {
    scenario = await seedCustomerExperienceScenario(request);
  });

  test.afterEach(async ({ request }) => {
    if (scenario) {
      await cleanupCustomerScenario(request, scenario);
    }
  });

  test('Acceptance: Invalid PIN input triggers error feedback and keeps terminal locked', async ({ page }) => {
    await establishWaiterSession(page, scenario);
    await page.goto(OPERATIONS_URL);

    await enterPin(page, '9999');

    // Terminal kilitli kalır: PIN ekranı ve hata mesajı görünür, operasyon kabuğu açılmaz.
    await expect(page.getByRole('heading', { name: 'Personel PIN Girişi' })).toBeVisible({ timeout: 5000 });
    await expect(page.getByText('Geçersiz PIN veya personel yetkisi yok.')).toBeVisible({ timeout: 5000 });
    await expect(page.getByTestId('operations-calls-drawer-toggle')).toBeHidden();
    await expect(tableCard(page, scenario.tableNumber)).toBeHidden();
  });

  test('Acceptance: Mobile 320px viewport has zero horizontal overflow and preserves touch accessibility', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 600 });
    await establishWaiterSession(page, scenario, { terminalName: 'Mobil POS 320' });
    await unlockOperations(page);

    // Gerçek masa verisi yüklendikten sonra ölçülür.
    const card = tableCard(page, scenario.tableNumber);
    await expect(card).toBeVisible({ timeout: 15000 });

    const assertNoHorizontalOverflow = async () => {
      const { scrollWidth, clientWidth } = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
      }));
      expect(scrollWidth).toBeLessThanOrEqual(clientWidth + 2);
    };
    await assertNoHorizontalOverflow();

    // Birincil dokunma hedefleri en az 36 px yüksekliğindedir.
    for (const target of [page.getByTestId('operations-calls-drawer-toggle'), page.getByRole('button', { name: 'Kilitle' }), card]) {
      const box = await target.boundingBox();
      expect(box).not.toBeNull();
      expect(box!.height).toBeGreaterThanOrEqual(36);
    }

    // Oturum detay çekmecesi açıkken de yatay taşma olmamalıdır.
    await openTableDrawer(page, scenario.tableNumber);
    await assertNoHorizontalOverflow();
  });

  test('Acceptance: Request bill transitions session to BillRequested without simulating payment settlement', async ({
    page,
    request,
  }) => {
    await establishWaiterSession(page, scenario);
    await unlockOperations(page);

    const drawer = await openTableDrawer(page, scenario.tableNumber);
    const requestBillBtn = drawer.getByRole('button', { name: /Hesap İste/ });
    await expect(requestBillBtn).toBeVisible({ timeout: 5000 });
    await requestBillBtn.click();

    // Arayüz: masa "Hesap İstendi" olur; sipariş girişi ve tekrar hesap isteme kapanır.
    await expect(tableCard(page, scenario.tableNumber)).toHaveAccessibleName(/Durum: Hesap İstendi/, {
      timeout: 10000,
    });
    await expect(drawer.getByRole('button', { name: /Hesap İste/ })).toBeHidden({ timeout: 10000 });
    await expect(drawer.getByRole('button', { name: /Yeni Sipariş Gir/ })).toBeHidden();

    // Sunucu: oturum BillRequested durumundadır; ödenmiş veya kapanmış sayılmaz.
    const session = await fetchSession(request, scenario);
    expect(session.status).toBe('BillRequested');
  });

  test('Acceptance: Cross-branch and cross-tenant direct API access is forbidden (403)', async ({ request }) => {
    const statusUrl = `/api/v1/floor/branches/${scenario.branchId}/status`;

    // Doğru şubeye kapsamlı garson erişebilir.
    const ownWaiter = mintDevAdminToken(scenario.tenantId, scenario.branchId, 'Waiter');
    const ownResp = await request.get(statusUrl, { headers: { Authorization: `Bearer ${ownWaiter}` } });
    expect(ownResp.status(), await ownResp.text()).toBe(200);

    // Aynı işletmenin başka şubesine (tohumlanmış "uptown") kapsamlı garson bu şubeyi okuyamaz.
    const otherBranchWaiter = mintDevAdminToken(scenario.tenantId, 'd2222222-2222-2222-2222-222222222222', 'Waiter');
    const crossBranch = await request.get(statusUrl, { headers: { Authorization: `Bearer ${otherBranchWaiter}` } });
    expect(crossBranch.status(), await crossBranch.text()).toBe(403);

    // Başka işletmenin (tohumlanmış ikinci işletme) garsonu bu şubeyi okuyamaz.
    const foreignWaiter = mintDevAdminToken(
      '22222222-2222-2222-2222-222222222222',
      'd4444444-4444-4444-4444-444444444444',
      'Waiter'
    );
    const crossTenant = await request.get(statusUrl, { headers: { Authorization: `Bearer ${foreignWaiter}` } });
    expect(crossTenant.status(), await crossTenant.text()).toBe(403);

    // Kimliği sistemde bulunmayan (iptal edilmiş/uydurma) personel belirteci kabul edilmez.
    const unknownWaiter = mintDevAdminToken(scenario.tenantId, '00000000-0000-0000-0000-000000000099', 'Waiter');
    const unknownResp = await request.get(statusUrl, { headers: { Authorization: `Bearer ${unknownWaiter}` } });
    expect([401, 403]).toContain(unknownResp.status());

    // Kimliksiz istek reddedilir.
    const anonymous = await request.get(statusUrl);
    expect(anonymous.status()).toBe(401);
  });
});
