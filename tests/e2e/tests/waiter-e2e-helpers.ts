import crypto from 'node:crypto';
import { expect, type APIRequestContext, type Page } from '@playwright/test';
import { mintDevAdminToken, type SeededCustomerScenario } from './e2e-catalog-seed';
import { mintDevCustomerToken } from './realtime-e2e-helpers';

export const OPERATIONS_URL = 'http://127.0.0.1:3002';
export const VALID_PIN = '1234';

export interface WaiterSessionOptions {
  /** Tohumlanmış şube kapsamlı personel rolü; varsayılan Garson. */
  role?: 'Waiter' | 'Cashier' | 'Kitchen' | 'Bar' | 'BranchManager';
  terminalName?: string;
  /** Çerezdeki personel belirtecinin şube kapsamı; verilmezse senaryonun şubesi kullanılır. */
  tokenBranchId?: string;
}

function readSubject(jwt: string): string {
  const payload = JSON.parse(Buffer.from(jwt.split('.')[1] ?? '', 'base64url').toString('utf8'));
  return payload.sub as string;
}

/**
 * Operasyon arayüzü için gerçek çerez tabanlı personel oturumu kurar.
 *
 * Terminal eşleştirme ve PIN doğrulama uçları tarayıcı sınırında taklit edilir; bu iki akış
 * `TrustedTerminalAndPin*` entegrasyon testleriyle gerçek veritabanına karşı ayrıca doğrulanır.
 * Diğer bütün istekler (kat planı, oturum, sipariş, servis çağrısı, SignalR) gerçek API'ye,
 * PIN girişinin üreteceği çerezlerle aynı adlı erişim ve CSRF çerezleriyle gider. Belirteç,
 * `/api/v1/dev/seed` ile tohumlanan şube kapsamlı personel kimliğine aittir (varsayılan Garson).
 */
export async function establishWaiterSession(
  page: Page,
  scenario: SeededCustomerScenario,
  options: WaiterSessionOptions = {}
): Promise<{ waiterToken: string; staffUserId: string }> {
  const terminalName = options.terminalName ?? 'Garson POS E2E';
  const role = options.role ?? 'Waiter';
  const waiterToken = mintDevAdminToken(scenario.tenantId, options.tokenBranchId ?? scenario.branchId, role);
  const staffUserId = readSubject(waiterToken);
  const csrfToken = crypto.randomBytes(24).toString('hex');

  await page.context().addCookies([
    { name: 'restaurant_access_token', value: waiterToken, url: OPERATIONS_URL, httpOnly: true, sameSite: 'Lax' },
    { name: 'restaurant_csrf_token', value: csrfToken, url: OPERATIONS_URL, httpOnly: false, sameSite: 'Strict' },
  ]);

  await page.route('**/api/v1/terminals/current', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        terminalId: crypto.randomUUID(),
        tenantId: scenario.tenantId,
        branchId: scenario.branchId,
        terminalName,
        deviceIdentifier: 'dev-e2e-waiter',
        isActive: true,
      }),
    });
  });

  await page.route('**/api/v1/auth/pin/login', async (route) => {
    const data = JSON.parse(route.request().postData() || '{}');
    if (data.pin === VALID_PIN) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          user: {
            userId: staffUserId,
            tenantId: scenario.tenantId,
            branchId: scenario.branchId,
            role,
            permissions: [],
          },
        }),
      });
      return;
    }

    await route.fulfill({
      status: 401,
      contentType: 'application/problem+json',
      body: JSON.stringify({ status: 401, detail: 'Geçersiz PIN veya personel yetkisi yok.' }),
    });
  });

  // Gerçek çıkış ucu, bütün E2E testlerinin paylaştığı tohumlanmış sentetik garson oturumunu kalıcı
  // olarak iptal eder ve sonraki testleri 401'e düşürür; bu yüzden PIN girişi gibi taklit edilir.
  // Gerçek iptal davranışı `StaffPinAndLogoutIntegrationTests` ile doğrulanır.
  await page.route('**/api/v1/auth/pin/logout', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ message: 'Logged out from terminal successfully.' }),
    });
  });

  return { waiterToken, staffUserId };
}

export async function enterPin(page: Page, pin: string): Promise<void> {
  await expect(page.getByRole('heading', { name: 'Personel PIN Girişi' })).toBeVisible({ timeout: 15000 });
  for (const digit of pin) {
    await page.getByRole('button', { name: digit, exact: true }).click();
  }
}

/** Kilit ekranından geçip operasyon kabuğunun yüklendiğini doğrular. */
export async function unlockOperations(page: Page): Promise<void> {
  await page.goto(OPERATIONS_URL);
  await enterPin(page, VALID_PIN);
  await expect(page.getByTestId('operations-calls-drawer-toggle')).toBeVisible({ timeout: 15000 });
}

export function tableCard(page: Page, tableNumber: string) {
  return page.getByRole('button', { name: new RegExp(`^${tableNumber} - `) });
}

/** Masa kartına dokunup oturum detay çekmecesini açar. */
export async function openTableDrawer(page: Page, tableNumber: string) {
  const card = tableCard(page, tableNumber);
  await expect(card).toBeVisible({ timeout: 15000 });
  await card.click();
  const drawer = page.getByRole('dialog', { name: new RegExp(`^${tableNumber} - `) });
  await expect(drawer).toBeVisible({ timeout: 10000 });
  await expect(drawer.getByText('Oturma süresi', { exact: true })).toBeVisible({ timeout: 10000 });
  return drawer;
}

/** Müşteri adına gerçek API üzerinden servis çağrısı oluşturur. */
export async function createCustomerServiceRequest(
  request: APIRequestContext,
  scenario: SeededCustomerScenario,
  requestType: 'Waiter' | 'Water' | 'Napkin' | 'Assistance',
  note: string
): Promise<{ id: string; status: string }> {
  const customerToken = mintDevCustomerToken(scenario.tenantId, scenario.branchId, scenario.sessionId);
  const res = await request.post('/api/v1/customer/service-requests', {
    headers: {
      Authorization: `Bearer ${customerToken}`,
      'Content-Type': 'application/json',
      'Idempotency-Key': `e2e-call-${crypto.randomUUID()}`,
    },
    data: { requestType, note },
  });
  expect(res.status(), await res.text()).toBe(200);
  return res.json();
}

export async function fetchSession(
  request: APIRequestContext,
  scenario: SeededCustomerScenario,
  sessionId = scenario.sessionId
): Promise<{ id: string; status: string; tableId: string; concurrencyToken: string }> {
  const res = await request.get(`/api/v1/floor/branches/${scenario.branchId}/sessions/${sessionId}`, {
    headers: { Authorization: `Bearer ${scenario.adminToken}` },
  });
  expect(res.status(), await res.text()).toBe(200);
  return res.json();
}
