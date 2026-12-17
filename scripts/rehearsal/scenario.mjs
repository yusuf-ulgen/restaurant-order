import crypto from 'node:crypto';
import { createClient, idempotencyKey } from './client.mjs';

const ifMatch = (token) => ({ 'If-Match': `"${token}"` });

/**
 * Yeni bir işletmeyi gerçek yolla kurar: Süper Admin işletmeyi açar, davet e-postası gelir, yönetici e-postadaki
 * bağlantıyla parolasını belirler ve menüsü ile masalarını girer. Veritabanına doğrudan hiçbir şey yazılmaz.
 */
export async function setUpRestaurant({ connect, superAdmin, waitForMail, branches = 1, tablesPerBranch = 2 }) {
  const suffix = crypto.randomUUID().slice(0, 8);
  const platform = createClient(connect('platform'));
  await platform.post('/api/v1/auth/login', superAdmin);
  const adminEmail = `yonetici-${suffix}@example.test`;
  await platform.post('/api/v1/platform/tenants', {
    name: `Prova Lokantası ${suffix}`, slug: `prova-${suffix}`, brandName: 'Prova', branchName: 'Merkez', branchSlug: 'merkez',
    timezone: 'Europe/Istanbul', currency: 'TRY', adminEmail, adminName: 'Prova Yöneticisi', planId: null,
  });

  const mail = await waitForMail(adminEmail);
  const link = mail.match(/https:\/\/\S+#\/accept-invitation\?token=(\S+)/);
  if (!link) throw new Error('The invitation mail has no link.');
  const admin = createClient(connect('admin'));
  const password = crypto.randomBytes(18).toString('base64url');
  await admin.post('/api/v1/staff/accept-invitation', { invitationToken: decodeURIComponent(link[1]), password });
  await admin.post('/api/v1/auth/login', { email: adminEmail, password, tenantSlug: `prova-${suffix}` });

  const first = (await admin.get('/api/v1/restaurant-config/branches'))[0];
  const all = [first];
  for (let i = 2; i <= branches; i++) {
    const branch = await admin.post('/api/v1/restaurant-config/branches', { brandId: first.brandId, name: `Şube ${i}`, slug: `sube-${i}`, timezone: 'Europe/Istanbul', currency: 'TRY' });
    all.push(branch);
  }

  const venues = [];
  for (const branch of all) venues.push(await setUpBranch(admin, branch, tablesPerBranch));
  return { admin, adminEmail, password, tenantSlug: `prova-${suffix}`, venues };
}

async function setUpBranch(admin, branch, tableCount) {
  const catalog = `/api/v1/catalog/branches/${branch.id}`;
  const config = `/api/v1/restaurant-config/branches/${branch.id}`;
  const menu = await admin.post(`${catalog}/menus`, { name: 'Ana Menü', slug: 'ana-menu', description: null });
  await admin.post(`${catalog}/menus/${menu.id}/activate`, undefined, ifMatch(menu.concurrencyToken));
  const station = await admin.post(`${config}/stations`, { code: 'mutfak', displayName: 'Mutfak', stationType: 'Kitchen', sortOrder: 0 });

  const items = [];
  for (let c = 1; c <= 4; c++) {
    const category = await admin.post(`${catalog}/menus/${menu.id}/categories`, { name: `Bölüm ${c}`, slug: `bolum-${c}`, description: null, sortOrder: c });
    for (let i = 1; i <= 8; i++) {
      items.push(await admin.post(`${catalog}/menus/${menu.id}/items`, {
        categoryId: category.id, name: `Ürün ${c}-${i}`, slug: `urun-${c}-${i}`, preparationStationId: station.id,
        basePriceMinorUnits: 5000 + i * 500, shortDescription: 'Prova ürünü', sortOrder: i,
      }));
    }
  }

  const area = await admin.post(`${config}/dining-areas`, { name: 'Salon', code: 'salon', areaType: 'Indoor', sortOrder: 1 });
  const floor = `/api/v1/floor/branches/${branch.id}`;
  const tables = [];
  for (let t = 1; t <= tableCount; t++) {
    const table = await admin.post(`${floor}/tables`, { diningAreaId: area.id, tableNumber: `${t}`, name: `Masa ${t}`, capacity: 4, shape: 'Square', positionX: (t % 10) * 110, positionY: Math.floor(t / 10) * 110, width: 80, height: 80, rotationDegrees: 0 });
    const { token } = await admin.get(`${floor}/tables/${table.id}/qr`);
    const session = await admin.post(`${floor}/tables/${table.id}/sessions`, { guestCount: 2 });
    await admin.post(`${floor}/sessions/${session.id}/activate`, undefined, ifMatch(session.concurrencyToken));
    tables.push({ id: table.id, number: t, qr: token, sessionId: session.id });
  }
  return { branchId: branch.id, items, tables };
}

/** Müşteri: QR'ı okutur, menüyü açar ve sipariş verir. */
export async function openTable(connection, table) {
  const guest = createClient(connection);
  const entry = await guest.post('/api/v1/qr/exchange', { token: table.qr });
  return { guest, entry };
}

export function orderBody(menuItems, fingerprint, quantity = 1) {
  return {
    items: menuItems.map((item) => ({ menuItemId: item.id, itemVariantId: null, quantity, customerNote: null, selectedModifiers: [], clientExpectedUnitPriceMinorUnits: item.basePriceMinorUnits })),
    clientPricingPolicyFingerprint: fingerprint,
    clientExpectedTotalMinorUnits: menuItems.reduce((sum, item) => sum + item.basePriceMinorUnits * quantity, 0),
  };
}

export const placeOrder = (guest, body) => guest.send('POST', '/api/v1/customer/orders', { body, headers: { 'Idempotency-Key': idempotencyKey() } });
