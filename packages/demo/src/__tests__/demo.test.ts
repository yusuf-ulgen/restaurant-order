import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { allocate } from '../billing';
import { createSeed, DEMO_STAFF } from '../seed';
import { DemoServer, readIdentity, writeIdentity } from '../server';
import { DemoStore, siblingOrigin } from '../store';

/* eslint-disable @typescript-eslint/no-explicit-any */

let store: DemoStore;
let server: DemoServer;

async function call(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<{ status: number; data: any }> {
  const response = await server.fetch(new URL(`/api/v1${path}`, window.location.origin), { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await response.text();
  return { status: response.status, data: text && response.headers.get('Content-Type')?.includes('json') ? JSON.parse(text) : text };
}

const get = async (path: string) => {
  const { status, data } = await call('GET', path);
  expect(status, path).toBe(200);
  return data;
};
const state = async () => (await store.read()).state;
const enterPin = (role: string) => call('POST', '/auth/pin/login', { pin: DEMO_STAFF.find((s) => s.role === role)!.pin });
const key = () => ({ 'Idempotency-Key': crypto.randomUUID() });

beforeEach(() => {
  localStorage.clear();
  store = new DemoStore();
  server = new DemoServer(store);
});

afterEach(() => vi.restoreAllMocks());

async function scanTable(code = 'demo-kadikoy-1') {
  expect((await call('POST', '/qr/exchange', { token: code })).status).toBe(200);
  return get('/customer/session');
}

async function orderKebab(session: any, quantity = 2, headers = key()) {
  const menu = await get(`/catalog/branches/${session.branchId}/runtime-menu`);
  const item = menu.menus[0].categories.flatMap((c: any) => c.items).find((i: any) => i.name === 'Adana Kebap');
  const items = [{ menuItemId: item.id, itemVariantId: null, quantity, customerNote: 'Acısız', selectedModifiers: [], clientExpectedUnitPriceMinorUnits: item.basePriceMinorUnits }];
  return call('POST', '/customer/orders', { items, clientPricingPolicyFingerprint: menu.pricingPolicyFingerprint, clientExpectedTotalMinorUnits: item.basePriceMinorUnits * quantity }, headers);
}

describe('Sunucusuz demo', () => {
  it('bir yemeği QR koddan satış raporuna kadar taşır', async () => {
    const session = await scanTable();
    const floor = `/floor/branches/${session.branchId}`;
    const { status, data: order } = await orderKebab(session);
    expect(status).toBe(200);
    expect(order).toMatchObject({ status: 'Submitted', totalMinorUnits: 76000, roundNumber: 1 });

    await enterPin('Kitchen');
    const kds = `/kds/branches/${session.branchId}/tickets`;
    const ticket = (await get(`${kds}?queue=Kitchen&view=Active`)).tickets.find((t: any) => t.orderId === order.id);
    expect(ticket.items[0]).toMatchObject({ itemName: 'Adana Kebap', customerNote: 'Acısız' });
    const started = await call('POST', `${kds}/${ticket.id}/acknowledge`, {}, { 'If-Match': `"${ticket.concurrencyToken}"` });
    expect(started.data.status).toBe('Acknowledged');
    expect((await call('POST', `${kds}/${ticket.id}/ready`, {}, { 'If-Match': `"${ticket.concurrencyToken}"` })).status).toBe(409);
    expect((await call('POST', `${kds}/${ticket.id}/ready`, {})).data.status).toBe('Ready');
    expect((await call('POST', `${kds}/${ticket.id}/recall`, {})).data).toMatchObject({ status: 'Acknowledged', recallCount: 1 });
    await call('POST', `${kds}/${ticket.id}/ready`, {});

    await enterPin('Waiter');
    const sessionPath = `${floor}/sessions/${session.sessionId}`;
    const [ready] = await get(`${floor}/orders/ready-items`);
    expect((await call('POST', `${sessionPath}/close`, {})).data.errorCode).toBe('SESSION_HAS_UNSERVED_ITEMS');
    await call('POST', `${sessionPath}/orders/${order.id}/items/${ready.itemId}/serve`);
    expect((await call('POST', `${sessionPath}/bill/payments`, { method: 'Cash', amountMinorUnits: 100 }, key())).data.errorCode).toBe('BILL_NOT_REQUESTED');
    await call('POST', `${sessionPath}/request-bill`, {});

    const half = key();
    const pay = { method: 'ExternalPos', amountMinorUnits: 38000, tipMinorUnits: 1000, items: [{ orderItemId: ready.itemId, quantity: 1 }] };
    await call('POST', `${sessionPath}/bill/payments`, pay, half);
    expect((await call('POST', `${sessionPath}/bill/payments`, pay, half)).data).toMatchObject({ status: 'PartiallyPaid', balanceMinorUnits: 38000 });
    expect((await call('POST', `${sessionPath}/bill/payments`, { method: 'Cash', amountMinorUnits: 40000 }, key())).data.errorCode).toBe('BILL_BALANCE_EXCEEDED');
    expect((await call('POST', `${sessionPath}/close`, {})).data.errorCode).toBe('BILL_UNPAID_BALANCE');
    const paid = await call('POST', `${sessionPath}/bill/payments`, { method: 'Cash', amountMinorUnits: 38000, cashTenderedMinorUnits: 40000 }, key());
    expect(paid.data).toMatchObject({ status: 'Paid', balanceMinorUnits: 0 });
    expect(paid.data.payments[1].changeMinorUnits).toBe(2000);
    expect((await call('POST', `${sessionPath}/close`, {})).data.status).toBe('Closed');
    expect((await call('GET', '/customer/session')).data.title).toBe('Session Expired');

    const dashboard = await get(`/reports/branches/${session.branchId}/dashboard`);
    expect(dashboard.today).toMatchObject({ billCount: 1, totalSalesMinorUnits: 76000 });
    await enterPin('BranchManager');
    const days = `/billing/branches/${session.branchId}/day-closings`;
    expect((await get(`${days}/preview`)).report.closedBillCount).toBeGreaterThan(1);
    const closing = await call('POST', days, { openingFloatMinorUnits: 0, countedCashMinorUnits: 0, tipPoolWork: [] }, key());
    expect(closing.data.sequenceNumber).toBe(1);
    expect((await call('POST', days, { openingFloatMinorUnits: 0, countedCashMinorUnits: 0 }, key())).data.errorCode).toBe('DAY_HAS_NO_ACTIVITY');
  });

  it('aynı siparişi iki kez yazmaz, fiyatı değişen veya tükenen ürünü reddeder', async () => {
    const session = await scanTable();
    const once = key();
    const first = await orderKebab(session, 1, once);
    expect((await orderKebab(session, 1, once)).data.id).toBe(first.data.id);
    expect(await get('/customer/orders')).toHaveLength(1);

    const { items, menus } = await state();
    const kebab = items.find((i) => i.branchId === session.branchId && i.name === 'Adana Kebap')!;
    const menuId = menus.find((m) => m.branchId === session.branchId)!.id;
    const wrong = { items: [{ menuItemId: kebab.id, quantity: 1, clientExpectedUnitPriceMinorUnits: 1 }] };
    expect((await call('POST', '/customer/orders', wrong, key())).data.extensions.errorCode).toBe('ORDER_PRICE_CHANGED');
    const kofte = items.find((i) => i.branchId === session.branchId && i.name === 'Izgara Köfte')!;
    expect((await call('POST', '/customer/orders', { items: [{ menuItemId: kofte.id, quantity: 1 }] }, key())).data.errorCode).toBe('INVALID_VARIANT');

    await call('POST', `/catalog/branches/${session.branchId}/menus/${menuId}/items/${kebab.id}/quick-86`, { reasonCode: 'SoldOut' });
    expect((await orderKebab(session)).data.errorCode).toBe('ITEM_OUT_OF_STOCK');
    expect((await get(`/kds/branches/${session.branchId}/stock-items?queue=Kitchen`)).find((i: any) => i.menuItemId === kebab.id).isAvailable).toBe(false);
  });

  it('indirim, iade ve hazırlanan ürünün iptali garson için müdür onayı ister', async () => {
    const { branches, orders, sessions, staff } = await state();
    const order = orders[0]!;
    const path = `/floor/branches/${branches[0]!.id}/sessions/${sessions[0]!.id}`;
    const manager = staff.find((s) => s.role === 'BranchManager')!;
    await enterPin('Waiter');
    const discount = { type: 'Percent', value: 1000, reason: 'İkram' };
    expect((await call('POST', `${path}/bill/discount`, discount)).status).toBe(403);
    const approved = await call('POST', `${path}/bill/discount`, { ...discount, supervisorUserId: manager.userId, supervisorPin: '1111' });
    expect(approved.data.discountMinorUnits).toBe(Math.round(approved.data.grossMinorUnits * 0.1));
    expect(approved.data.lines.reduce((sum: number, l: any) => sum + l.payableMinorUnits, 0)).toBe(approved.data.totalMinorUnits);

    const cancel = (itemId: string) => call('POST', `${path}/orders/${order.id}/items/${itemId}/cancel`, { reason: 'Vazgeçti' });
    const ticket = (await state()).tickets.find((t) => t.itemIds.includes(order.items[0]!.id))!;
    await call('POST', `/kds/branches/${branches[0]!.id}/tickets/${ticket.id}/acknowledge`, { itemId: order.items[0]!.id });
    expect((await cancel(order.items[0]!.id)).status).toBe(403);
    expect((await cancel(order.items[1]!.id)).status).toBe(200);
  });

  it('masayı taşır ve birleştirir; müşterinin telefonu yeni masada sürer', async () => {
    const session = await scanTable();
    await orderKebab(session);
    const { tables, sessions } = await state();
    await enterPin('Waiter');
    const floor = `/floor/branches/${session.branchId}`;
    const target = tables.find((t) => t.branchId === session.branchId && t.tableNumber === '9')!;
    expect((await call('POST', `${floor}/sessions/${session.sessionId}/transfer`, { targetTableId: sessions[0]!.tableId })).status).toBe(409);
    await call('POST', `${floor}/sessions/${session.sessionId}/transfer`, { targetTableId: target.id });
    expect((await get('/customer/session')).tableNumber).toBe('9');
    await call('POST', `${floor}/sessions/${session.sessionId}/merge`, { targetSessionId: sessions[0]!.id });
    expect((await get('/customer/session')).sessionId).toBe(sessions[0]!.id);
    expect((await get(`${floor}/sessions/${sessions[0]!.id}/orders`)).map((o: any) => o.roundNumber)).toEqual([2, 1]);
  });

  it('garson çağrısını ve demo kart ödemesini işler', async () => {
    const session = await scanTable();
    await orderKebab(session, 1);
    const created = await call('POST', '/customer/service-requests', { requestType: 'Water', note: null }, key());
    const requests = `/floor/branches/${session.branchId}/service-requests`;
    expect((await get(`${requests}?status=active`)).map((r: any) => r.id)).toContain(created.data.id);
    await call('POST', `${requests}/${created.data.id}/acknowledge`, {});
    await call('POST', `${requests}/${created.data.id}/complete`, {});
    expect(await get('/customer/service-requests/open')).toEqual([]);

    expect((await get('/customer/bill/online-payments')).isEnabled).toBe(false);
    await call('PUT', `/restaurant-config/branches/${session.branchId}/features/override`, { flags: { OnlinePayments: true } });
    await call('POST', `/floor/branches/${session.branchId}/sessions/${session.sessionId}/request-bill`, {});
    const paid = await call('POST', '/customer/bill/online-payments', { amountMinorUnits: 38000, tipMinorUnits: 0 }, key());
    expect((await get(`/customer/bill/online-payments/${paid.data.id}`)).status).toBe('Succeeded');
    expect((await get('/customer/bill')).status).toBe('Paid');
    expect(await get(`/payments/branches/${session.branchId}/online`)).toHaveLength(1);
  });

  it('menüyü, masaları, ayarları ve personeli düzenler', async () => {
    const seed = await state();
    const branchId = seed.branches[0]!.id;
    const catalog = `/catalog/branches/${branchId}`;
    const menu = `${catalog}/menus/${seed.menus[0]!.id}`;
    const category = (await call('POST', `${menu}/categories`, { name: 'Kahvaltı', slug: 'kahvalti', sortOrder: 9 })).data;
    expect((await call('POST', `${menu}/categories`, { name: 'Kahvaltı', slug: 'kahvalti' })).status).toBe(409);
    const item = (await call('POST', `${menu}/items`, { categoryId: category.id, name: 'Menemen', slug: 'menemen', basePriceMinorUnits: 15000 })).data;
    await call('PUT', `${menu}/items/${item.id}/price`, { basePriceMinorUnits: 16000, concurrencyToken: item.concurrencyToken });
    expect((await call('PUT', `${menu}/items/${item.id}/price`, { basePriceMinorUnits: 1, concurrencyToken: item.concurrencyToken })).status).toBe(409);
    await call('POST', `${menu}/items/${item.id}/variants`, { name: 'Büyük', absolutePriceMinorUnits: 20000 });
    const group = (await call('POST', `${catalog}/modifier-groups`, { name: 'Yumurta', minSelections: 0, maxSelections: 1 })).data;
    await call('POST', `${menu}/items/${item.id}/modifier-groups`, { modifierGroupId: group.id });
    await call('POST', `${catalog}/modifier-groups/${group.id}/options`, { name: 'Ekstra', priceDeltaMinorUnits: 500 });
    const runtime = (await get(`${catalog}/runtime-menu`)).menus[0].categories.at(-1).items[0];
    expect(runtime).toMatchObject({ basePriceMinorUnits: 16000, variants: [{ name: 'Büyük' }], modifierGroups: [{ name: 'Yumurta', options: [{ name: 'Ekstra' }] }] });
    const ids = (await get(`${menu}/categories`)).map((c: any) => ({ id: c.id })).reverse();
    expect((await call('POST', `${menu}/categories/reorder`, { items: ids })).data[0].id).toBe(category.id);

    const tables = `/floor/branches/${branchId}/tables`;
    const table = (await call('POST', tables, { diningAreaId: seed.areas[0]!.id, tableNumber: '50', name: 'Masa 50', capacity: 2 })).data;
    expect((await get(`${tables}/${table.id}/qr`)).svg).toContain('<svg');
    await call('POST', `${tables}/${table.id}/qr/rotate`, {});
    expect((await call('GET', `/qr/resolve?token=${table.publicCode}`)).status).toBe(410);
    expect((await call('GET', `/qr/resolve?token=${table.publicCode}.v2`)).data.tableNumber).toBe('50');
    expect((await call('POST', `${tables}/${table.id}/deactivate`, {})).data.isActive).toBe(false);

    const config = `/restaurant-config/branches/${branchId}`;
    await call('PUT', `${config}/settings`, { isOrderTakingEnabled: false });
    expect((await orderKebab(await scanTable())).data.errorCode).toBe('ORDER_TAKING_DISABLED');
    await call('PUT', `/restaurant-config/brands/${seed.brandId}/theme`, { displayName: 'Yeni Ad' });
    expect((await get(`${config}/theme`)).brandDisplayName).toBe('Yeni Ad');
    expect((await call('POST', `${config}/stations`, { code: 'TATLI', displayName: 'Tatlı', stationType: 'Kitchen' })).data.sortOrder).toBe(2);

    const invited = (await call('POST', '/staff/invite', { email: 'yeni@demo.local', role: 'Waiter', branchId, displayName: 'Yeni' })).data;
    await call('POST', '/auth/pin/set', { userId: invited.userId, pin: '9876' });
    expect((await call('POST', '/auth/pin/login', { pin: '9876' })).data.user.role).toBe('Waiter');
    expect(JSON.stringify(await get(`/staff?branchId=${branchId}`))).not.toContain('9876');
  });

  it('parola kabul etmez ve platform uçlarını yalnızca Süper Admin düğmesine açar', async () => {
    expect((await call('POST', '/auth/login', { email: 'super@demo.local', password: 'gercek-parola' })).status).toBe(401);
    expect(Object.values({ ...localStorage }).join()).not.toContain('gercek-parola');
    expect((await call('GET', '/platform/tenants')).status).toBe(401);
    writeIdentity({ userId: 's', role: 'SuperAdmin', email: 'super@demo.local' });
    const { items } = await get('/platform/tenants?search=&status=&page=1');
    await call('PUT', `/platform/tenants/${items[1].id}/status`, { status: 'Suspended', reason: 'Deneme' }, { 'If-Match': `"${items[1].concurrencyToken}"` });
    expect((await get('/platform/audit')).items[0]).toMatchObject({ eventType: 'tenant_suspended', tenantName: items[1].name });
    await call('POST', '/platform/plans', { name: 'Deneme', monthlyFeeMinorUnits: 1, currency: 'TRY', commissionBasisPoints: 0, fixedFeeMinorUnits: 0, isActive: true });
    expect(await get('/platform/plans')).toHaveLength(3);
    expect((await get('/platform/health')).isRedisHealthy).toBe(true);
    const now = new Date();
    expect((await get(`/platform/revenue?year=${now.getFullYear()}&month=${now.getMonth() + 1}`)).monthlyPlanFees[0].amountMinorUnits).toBeGreaterThan(0);
    await call('POST', '/auth/logout');
    expect(readIdentity().role).toBeUndefined();
  });

  it('bilinmeyen isteğe 404 döner, başka sekmenin yazdığını ezmez', async () => {
    expect((await call('GET', '/olmayan')).status).toBe(404);
    const { revision, state: mine } = await store.read();
    expect(await new DemoStore().write(revision, createSeed())).toBe(true);
    expect(await store.write(revision, mine)).toBe(false);
  });

  it('hesap paylaşımında kuruş kaybetmez', () => {
    expect(allocate(100, [1, 1, 1])).toEqual([34, 33, 33]);
    expect(allocate(5, [0, 0])).toEqual([0, 0]);
  });

  it('kardeş ekranların adresini yalnızca dört alt ad için verir', () => {
    expect(siblingOrigin('order', { protocol: 'https:', hostname: 'ops.ornek.com', port: '' })).toBe('https://order.ornek.com');
    expect(siblingOrigin('order', { protocol: 'https:', hostname: 'restaurant-ops.vercel.app', port: '' })).toBeNull();
  });
});
