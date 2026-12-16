import crypto from 'node:crypto';
import type { APIRequestContext } from '@playwright/test';

export interface SeededCustomerScenario {
  tenantId: string;
  branchId: string;
  diningAreaId: string;
  tableId: string;
  tableNumber: string;
  sessionId: string;
  qrToken: string;
  menuId: string;
  categoryIdBurger: string;
  categoryIdDrink: string;
  itemBurgerId: string;
  itemDrinkId: string;
  drinkName: string;
  itemOutOfStockId: string;
  variantSingleId: string;
  variantDoubleId: string;
  reqModifierGroupId: string;
  optModifierGroupId: string;
  adminToken: string;
}

export function mintDevAdminToken(
  tenantId: string,
  branchId?: string,
  role: string = 'RestaurantAdmin',
  userId: string = '00000000-0000-0000-0000-000000000001'
): string {
  const secret = process.env.E2E_JWT_SECRET || process.env.JWT_SECRET;
  if (!secret) {
    throw new Error('E2E_JWT_SECRET or JWT_SECRET environment variable is required');
  }
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT', kid: 'k1' })).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const exp = now + 3600;
  const claims: Record<string, any> = {
    sub: userId,
    sid: '00000000-0000-0000-0000-000000000002',
    jti: crypto.randomUUID().replace(/-/g, ''),
    principal_type: 'staff',
    role: role,
    auth_method: 'password',
    security_version: '1',
    iss: 'restaurant-order',
    aud: 'restaurant-order-clients',
    iat: now,
    nbf: now,
    exp: exp,
    tenant_id: tenantId,
  };
  if (branchId && role !== 'RestaurantAdmin') {
    const identity = (kind: string) => {
      const hex = crypto.createHash('sha256').update(`${tenantId}:${branchId}:${role}:${kind}`).digest('hex').slice(0, 32);
      return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
    };
    claims.sub = identity('user');
    claims.sid = identity('session');
  }
  if (branchId && role !== 'RestaurantAdmin') {
    claims.branch_id = branchId;
  }
  const payload = Buffer.from(JSON.stringify(claims)).toString('base64url');

  const signature = crypto.createHmac('sha256', secret).update(`${header}.${payload}`).digest('base64url');
  return `${header}.${payload}.${signature}`;
}

export async function seedCustomerExperienceScenario(
  request: APIRequestContext,
  tenantId = '11111111-1111-1111-1111-111111111111',
  branchId = 'd1111111-1111-1111-1111-111111111111'
): Promise<SeededCustomerScenario> {
  const adminToken = mintDevAdminToken(tenantId);
  const authHeaders = {
    Authorization: `Bearer ${adminToken}`,
    'Content-Type': 'application/json',
  };

  // 0. Ensure dev seed is run
  const seedRes = await request.post('/api/v1/dev/seed');
  if (!seedRes.ok()) {
    throw new Error(`CRITICAL: /api/v1/dev/seed failed: ${await seedRes.text()}`);
  }

  // 1. Dining Area
  const areasRes = await request.get(`/api/v1/restaurant-config/branches/${branchId}/dining-areas`, {
    headers: authHeaders,
  });
  if (!areasRes.ok()) {
    throw new Error(`Failed to fetch dining areas: ${await areasRes.text()}`);
  }
  const areas = await areasRes.json();
  let diningAreaId = '';
  if (Array.isArray(areas) && areas.length > 0) {
    diningAreaId = areas[0].id;
  } else {
    const createAreaRes = await request.post(`/api/v1/restaurant-config/branches/${branchId}/dining-areas`, {
      headers: authHeaders,
      data: { name: 'E2E Salon', code: `e2e-salon-${Date.now()}`, areaType: 'Indoor', sortOrder: 1 },
    });
    if (!createAreaRes.ok()) throw new Error(`Create dining area failed: ${await createAreaRes.text()}`);
    const newArea = await createAreaRes.json();
    diningAreaId = newArea.id;
  }

  // 2. Table
  // Paylaşılan şubede masa numarası çakışmasını (409) önlemek için rastgele 4 hane yerine UUID parçası kullanılır.
  const uniqueTableNumber = `E2E-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
  const tableRes = await request.post(`/api/v1/floor/branches/${branchId}/tables`, {
    headers: authHeaders,
    data: {
      diningAreaId,
      tableNumber: uniqueTableNumber,
      name: `Masa ${uniqueTableNumber}`,
      capacity: 4,
      shape: 'Square',
      positionX: 100,
      positionY: 100,
      width: 80,
      height: 80,
      rotationDegrees: 0,
    },
  });
  if (!tableRes.ok()) throw new Error(`Create table failed: ${await tableRes.text()}`);
  const table = await tableRes.json();

  // 3. QR Token
  const qrRes = await request.get(`/api/v1/floor/branches/${branchId}/tables/${table.id}/qr`, {
    headers: authHeaders,
  });
  if (!qrRes.ok()) throw new Error(`Get QR token failed: ${await qrRes.text()}`);
  const qrData = await qrRes.json();
  const qrToken = qrData.token;

  // 3b. Open and activate session on table so customer interacts with an active dining session
  const openSessionRes = await request.post(`/api/v1/floor/branches/${branchId}/tables/${table.id}/sessions`, {
    headers: authHeaders,
    data: { guestCount: 2 },
  });
  if (!openSessionRes.ok()) throw new Error(`Open session failed: ${await openSessionRes.text()}`);
  const openSession = await openSessionRes.json();

  const activateSessionRes = await request.post(`/api/v1/floor/branches/${branchId}/sessions/${openSession.id}/activate`, {
    headers: { ...authHeaders, 'If-Match': `"${openSession.concurrencyToken}"` },
  });
  if (!activateSessionRes.ok()) throw new Error(`Activate session failed: ${await activateSessionRes.text()}`);

  // 4. Create Menu & Activate
  const menuRes = await request.post(`/api/v1/catalog/branches/${branchId}/menus`, {
    headers: authHeaders,
    data: {
      name: `Müşteri Menüsü ${Date.now()}`,
      slug: `musteri-menusu-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`,
      description: 'Faz 7 E2E Test Menüsü',
    },
  });
  if (!menuRes.ok()) throw new Error(`Create menu failed: ${await menuRes.text()}`);
  const menu = await menuRes.json();

  const actMenuRes = await request.post(`/api/v1/catalog/branches/${branchId}/menus/${menu.id}/activate`, {
    headers: { ...authHeaders, 'If-Match': `"${menu.concurrencyToken}"` },
  });
  if (!actMenuRes.ok()) throw new Error(`Activate menu failed: ${await actMenuRes.text()}`);

  // 4b. Mutfak ve bar istasyonları (paylaşılan şubede sabit kodla yeniden kullanılır)
  const ensureStation = async (code: string, displayName: string, stationType: 'Kitchen' | 'Bar'): Promise<string> => {
    const url = `/api/v1/restaurant-config/branches/${branchId}/stations`;
    const find = async (): Promise<string | undefined> => {
      const listRes = await request.get(url, { headers: authHeaders });
      if (!listRes.ok()) throw new Error(`List stations failed: ${await listRes.text()}`);
      return (await listRes.json()).find((s: { code: string; id: string }) => s.code === code)?.id;
    };
    const existing = await find();
    if (existing) return existing;
    const res = await request.post(url, { headers: authHeaders, data: { code, displayName, stationType, sortOrder: 0 } });
    if (res.ok()) return (await res.json()).id;
    // Paralel test aynı istasyonu önce oluşturmuş olabilir.
    const concurrent = await find();
    if (!concurrent) throw new Error(`Create station failed: ${await res.text()}`);
    return concurrent;
  };
  const kitchenStationId = await ensureStation('e2e-mutfak', 'E2E Mutfak', 'Kitchen');
  const barStationId = await ensureStation('e2e-bar', 'E2E Bar', 'Bar');

  // 5. Categories
  const catBurgerRes = await request.post(`/api/v1/catalog/branches/${branchId}/menus/${menu.id}/categories`, {
    headers: authHeaders,
    data: {
      name: 'Burgerler',
      slug: `burgerler-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`,
      description: 'Gurme Burgerler',
      sortOrder: 1,
    },
  });
  if (!catBurgerRes.ok()) throw new Error(`Create category burger failed: ${await catBurgerRes.text()}`);
  const catBurger = await catBurgerRes.json();

  const catDrinkRes = await request.post(`/api/v1/catalog/branches/${branchId}/menus/${menu.id}/categories`, {
    headers: authHeaders,
    data: {
      name: 'İçecekler',
      slug: `icecekler-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`,
      description: 'Soğuk İçecekler',
      sortOrder: 2,
    },
  });
  if (!catDrinkRes.ok()) throw new Error(`Create category drink failed: ${await catDrinkRes.text()}`);
  const catDrink = await catDrinkRes.json();

  // 6. Item 1: Gourmet Burger (with image, tags, variants, modifiers)
  const burgerRes = await request.post(`/api/v1/catalog/branches/${branchId}/menus/${menu.id}/items`, {
    headers: authHeaders,
    data: {
      categoryId: catBurger.id,
      name: 'Gourmet Burger',
      preparationStationId: kitchenStationId,
      slug: `gourmet-burger-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`,
      basePriceMinorUnits: 18000,
      shortDescription: 'Özel gurme burger',
      fullDescription: 'Taze brioche ekmeği arasında 150g dana köftesi ve karamelize soğan.',
      imageUrl: 'https://images.unsplash.com/photo-1568901346375-23c9450c58cd',
      sortOrder: 1,
    },
  });
  if (!burgerRes.ok()) throw new Error(`Create burger item failed: ${await burgerRes.text()}`);
  const burger = await burgerRes.json();

  // Item 1 Metadata (Spicy, Dietary, Allergen)
  const metaRes = await request.put(`/api/v1/catalog/branches/${branchId}/menus/${menu.id}/items/${burger.id}/metadata`, {
    headers: { ...authHeaders, 'If-Match': `"${burger.concurrencyToken}"` },
    data: { spicyLevel: 1, dietaryTags: ['GlutenFree'], allergenTags: ['Sesame'] },
  });
  if (!metaRes.ok()) throw new Error(`Update burger metadata failed: ${await metaRes.text()}`);

  // Item 1 Variants
  const vSingleRes = await request.post(`/api/v1/catalog/branches/${branchId}/menus/${menu.id}/items/${burger.id}/variants`, {
    headers: authHeaders,
    data: { name: 'Tek Köfte', code: 'SNG', absolutePriceMinorUnits: 18000, sortOrder: 1, isDefault: true },
  });
  if (!vSingleRes.ok()) throw new Error(`Create variant single failed: ${await vSingleRes.text()}`);
  const vSingle = await vSingleRes.json();

  const vDoubleRes = await request.post(`/api/v1/catalog/branches/${branchId}/menus/${menu.id}/items/${burger.id}/variants`, {
    headers: authHeaders,
    data: { name: 'Çift Köfte', code: 'DBL', absolutePriceMinorUnits: 25000, sortOrder: 2, isDefault: false },
  });
  if (!vDoubleRes.ok()) throw new Error(`Create variant double failed: ${await vDoubleRes.text()}`);
  const vDouble = await vDoubleRes.json();

  // Helper to fetch latest item concurrency token
  const getBurgerToken = async (): Promise<string> => {
    const res = await request.get(`/api/v1/catalog/branches/${branchId}/menus/${menu.id}/items/${burger.id}`, {
      headers: authHeaders,
    });
    const data = await res.json();
    return data.concurrencyToken as string;
  };

  // Item 1 Required Modifier Group
  const reqModRes = await request.post(`/api/v1/catalog/branches/${branchId}/modifier-groups`, {
    headers: authHeaders,
    data: { name: 'Peynir Seçimi', minSelections: 1, maxSelections: 1, sortOrder: 1 },
  });
  if (!reqModRes.ok()) throw new Error(`Create req modifier group failed: ${await reqModRes.text()}`);
  const reqMod = await reqModRes.json();

  await request.post(`/api/v1/catalog/branches/${branchId}/modifier-groups/${reqMod.id}/options`, {
    headers: authHeaders,
    data: { name: 'Cheddar', priceDeltaMinorUnits: 2500, sortOrder: 1, isDefault: true },
  });
  await request.post(`/api/v1/catalog/branches/${branchId}/modifier-groups/${reqMod.id}/options`, {
    headers: authHeaders,
    data: { name: 'Kaşar', priceDeltaMinorUnits: 2000, sortOrder: 2, isDefault: false },
  });

  const tokenAfterReqMod = await getBurgerToken();
  const assignReqRes = await request.post(`/api/v1/catalog/branches/${branchId}/menus/${menu.id}/items/${burger.id}/modifier-groups`, {
    headers: { ...authHeaders, 'If-Match': `"${tokenAfterReqMod}"` },
    data: { modifierGroupId: reqMod.id, sortOrder: 1 },
  });
  if (!assignReqRes.ok()) throw new Error(`Assign req modifier group failed: ${await assignReqRes.text()}`);

  // Item 1 Optional Modifier Group
  const optModRes = await request.post(`/api/v1/catalog/branches/${branchId}/modifier-groups`, {
    headers: authHeaders,
    data: { name: 'Ekstralar', minSelections: 0, maxSelections: 2, sortOrder: 2 },
  });
  if (!optModRes.ok()) throw new Error(`Create opt modifier group failed: ${await optModRes.text()}`);
  const optMod = await optModRes.json();

  await request.post(`/api/v1/catalog/branches/${branchId}/modifier-groups/${optMod.id}/options`, {
    headers: authHeaders,
    data: { name: 'Karamelize Soğan', priceDeltaMinorUnits: 1500, sortOrder: 1, isDefault: false },
  });
  await request.post(`/api/v1/catalog/branches/${branchId}/modifier-groups/${optMod.id}/options`, {
    headers: authHeaders,
    data: { name: 'Mantar', priceDeltaMinorUnits: 1500, sortOrder: 2, isDefault: false },
  });

  const tokenAfterOptMod = await getBurgerToken();
  const assignOptRes = await request.post(`/api/v1/catalog/branches/${branchId}/menus/${menu.id}/items/${burger.id}/modifier-groups`, {
    headers: { ...authHeaders, 'If-Match': `"${tokenAfterOptMod}"` },
    data: { modifierGroupId: optMod.id, sortOrder: 2 },
  });
  if (!assignOptRes.ok()) throw new Error(`Assign opt modifier group failed: ${await assignOptRes.text()}`);

  // 7. Item 2: Ayran (Drink, no image). Şube genelindeki 86 listesinde ayırt edilebilmesi için masaya özgü ad taşır.
  const drinkName = `Ayran ${uniqueTableNumber}`;
  const drinkRes = await request.post(`/api/v1/catalog/branches/${branchId}/menus/${menu.id}/items`, {
    headers: authHeaders,
    data: {
      categoryId: catDrink.id,
      name: drinkName,
      preparationStationId: barStationId,
      slug: `ayran-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`,
      basePriceMinorUnits: 3000,
      shortDescription: 'Geleneksel yayık ayranı.',
      sortOrder: 1,
    },
  });
  if (!drinkRes.ok()) throw new Error(`Create drink item failed: ${await drinkRes.text()}`);
  const drink = await drinkRes.json();

  // 8. Item 3: Out of stock item (quick-86)
  const oosRes = await request.post(`/api/v1/catalog/branches/${branchId}/menus/${menu.id}/items`, {
    headers: authHeaders,
    data: {
      categoryId: catBurger.id,
      name: 'Özel Şef Burgeri',
      slug: `special-burger-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`,
      basePriceMinorUnits: 32000,
      shortDescription: 'Tükenen lezzet.',
      sortOrder: 2,
    },
  });
  if (!oosRes.ok()) throw new Error(`Create OOS item failed: ${await oosRes.text()}`);
  const oosItem = await oosRes.json();

  const quick86Res = await request.post(
    `/api/v1/catalog/branches/${branchId}/menus/${menu.id}/items/${oosItem.id}/quick-86`,
    {
      headers: { ...authHeaders, 'If-Match': `"${oosItem.concurrencyToken}"` },
      data: { reasonCode: 'SoldOut', note: 'Stok tükendi' },
    }
  );
  if (!quick86Res.ok()) throw new Error(`Quick 86 failed: ${await quick86Res.text()}`);

  return {
    tenantId,
    branchId,
    diningAreaId,
    tableId: table.id,
    tableNumber: uniqueTableNumber,
    sessionId: openSession.id,
    qrToken,
    menuId: menu.id,
    categoryIdBurger: catBurger.id,
    categoryIdDrink: catDrink.id,
    itemBurgerId: burger.id,
    itemDrinkId: drink.id,
    drinkName,
    itemOutOfStockId: oosItem.id,
    variantSingleId: vSingle.id,
    variantDoubleId: vDouble.id,
    reqModifierGroupId: reqMod.id,
    optModifierGroupId: optMod.id,
    adminToken,
  };
}

/** Masada borç veya servis edilmemiş ürün kalmasın diye oturumun kalemlerini yönetici yetkisiyle iptal eder. */
export async function cancelSessionItems(
  request: APIRequestContext,
  scenario: SeededCustomerScenario,
  sessionId: string
): Promise<void> {
  const headers = { Authorization: `Bearer ${scenario.adminToken}` };
  const url = `/api/v1/floor/branches/${scenario.branchId}/sessions/${sessionId}/orders`;
  const orders = await request.get(url, { headers });
  if (!orders.ok()) return;
  for (const order of await orders.json()) {
    let token = order.concurrencyToken;
    for (const item of order.items) {
      if (item.status === 'Cancelled') continue;
      const res = await request.post(`${url}/${order.id}/items/${item.id}/cancel`, {
        headers: { ...headers, 'If-Match': `"${token}"` },
        data: { reason: 'E2E temizliği' },
      });
      if (res.ok()) token = (await res.json()).concurrencyToken;
    }
  }
}

export async function cleanupCustomerScenario(
  request: APIRequestContext,
  scenario: SeededCustomerScenario
): Promise<void> {
  const authHeaders = {
    Authorization: `Bearer ${scenario.adminToken}`,
    'Content-Type': 'application/json',
  };

  try {
    const sessionsRes = await request.get(
      `/api/v1/floor/branches/${scenario.branchId}/tables/${scenario.tableId}/sessions`,
      { headers: authHeaders }
    );
    if (sessionsRes.ok()) {
      const sessions = await sessionsRes.json();
      for (const s of sessions) {
        if (s.status !== 'Closed') {
          await cancelSessionItems(request, scenario, s.id);
          let token = s.concurrencyToken;
          if (s.status === 'Open') {
            const actRes = await request.post(
              `/api/v1/floor/branches/${scenario.branchId}/sessions/${s.id}/activate`,
              { headers: authHeaders, data: { concurrencyToken: token } }
            );
            if (actRes.ok()) token = (await actRes.json()).concurrencyToken;
          }
          if (s.status !== 'BillRequested') {
            const billRes = await request.post(
              `/api/v1/floor/branches/${scenario.branchId}/sessions/${s.id}/request-bill`,
              { headers: authHeaders, data: { concurrencyToken: token } }
            );
            if (billRes.ok()) token = (await billRes.json()).concurrencyToken;
          }
          await request.post(
            `/api/v1/floor/branches/${scenario.branchId}/sessions/${s.id}/close`,
            { headers: authHeaders, data: { concurrencyToken: token, reason: 'E2E Cleanup' } }
          );
        }
      }
    }

    const tableGet = await request.get(
      `/api/v1/floor/branches/${scenario.branchId}/tables/${scenario.tableId}`,
      { headers: authHeaders }
    );
    if (tableGet.ok()) {
      const tableData = await tableGet.json();
      await request.post(
        `/api/v1/floor/branches/${scenario.branchId}/tables/${scenario.tableId}/deactivate`,
        { headers: authHeaders, data: { concurrencyToken: tableData.concurrencyToken } }
      );
    }
  } catch {
    // Non-fatal cleanup
  }
}
