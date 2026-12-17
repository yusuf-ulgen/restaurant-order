import type { RestaurantTableDto, StaffRole, TableShape } from '@restaurant-order/contracts';
import { openSession, placeOrder } from './orders';
import { seedHistory } from './seedHistory';
import { seedMenu } from './seedMenu';
import { DemoState, newId, nowIso, STATE_VERSION } from './state';

export const DEMO_STAFF: { name: string; role: StaffRole; email: string; pin?: string; label: string }[] = [
  { name: 'Deniz Yönetici', role: 'RestaurantAdmin', email: 'yonetici@demo.local', label: 'Restoran yöneticisi' },
  { name: 'Ekin Müdür', role: 'BranchManager', email: 'mudur@demo.local', pin: '1111', label: 'Müdür' },
  { name: 'Umut Garson', role: 'Waiter', email: 'garson@demo.local', pin: '2222', label: 'Garson' },
  { name: 'Derya Kasa', role: 'Cashier', email: 'kasa@demo.local', pin: '3333', label: 'Kasa' },
  { name: 'Toprak Mutfak', role: 'Kitchen', email: 'mutfak@demo.local', pin: '4444', label: 'Mutfak' },
  { name: 'Evren Bar', role: 'Bar', email: 'bar@demo.local', pin: '5555', label: 'Bar' },
];

/** Masa kodu sabittir: yazdırılan demo QR'ı, veriler sıfırlansa da aynı masayı açar. */
export const tableCode = (branchSlug: string, tableNumber: string): string => `demo-${branchSlug}-${tableNumber}`;

const FLAGS = { CustomerQrOrdering: true, CustomerServiceRequests: true, Tips: true, SplitBilling: true, OnlinePayments: false, KitchenDisplay: true, BarDisplay: true, Reservations: false, KioskMode: false };

function seedBranch(state: DemoState, name: string, slug: string, tableCount: number): void {
  const { tenantId } = state;
  const branchId = newId();
  const at = nowIso();
  const base = () => ({ id: newId(), tenantId, branchId, isActive: true, createdAtUtc: at, updatedAtUtc: at, concurrencyToken: newId() });
  state.branches.push({ id: branchId, name, slug });
  state.settings.push({
    branchId, branchName: name, timezone: 'Europe/Istanbul', currency: 'TRY', defaultLocale: 'tr-TR', supportedLocales: ['tr-TR'], pricesIncludeTax: true, defaultTaxRateBps: 1000,
    isServiceChargeEnabled: false, serviceChargeRateBps: 0, isOrderTakingEnabled: true, displayName: name, phoneNumber: null, email: null, address: 'Örnek Mahallesi, Demo Sokak No: 1', hasCustomSettings: true, concurrencyToken: newId(),
  });
  state.hours.push({ branchId, concurrencyToken: newId(), updatedAtUtc: at, days: [0, 1, 2, 3, 4, 5, 6].map((dayOfWeek) => ({ dayOfWeek, isClosed: false, slots: [{ openTime: '10:00', closeTime: '23:00' }] })) });

  const salon = { ...base(), name: 'Salon', code: 'SALON', areaType: 'Indoor' as const, sortOrder: 0 };
  const garden = { ...base(), name: 'Bahçe', code: 'BAHCE', areaType: 'Garden' as const, sortOrder: 1 };
  state.areas.push(salon, garden);
  const kitchen = { ...base(), code: 'MUTFAK', displayName: 'Mutfak', stationType: 'Kitchen' as const, sortOrder: 0 };
  const bar = { ...base(), code: 'BAR', displayName: 'Bar', stationType: 'Bar' as const, sortOrder: 1 };
  state.stations.push(kitchen, bar);

  const shapes: TableShape[] = ['Square', 'Round', 'Rectangle'];
  for (let i = 0; i < tableCount; i++) {
    const isGarden = i >= Math.ceil(tableCount * 0.6);
    const index = isGarden ? i - Math.ceil(tableCount * 0.6) : i;
    const shape = shapes[i % 3]!;
    const number = String(i + 1);
    const table: RestaurantTableDto = {
      ...base(), diningAreaId: (isGarden ? garden : salon).id, tableNumber: number, name: `Masa ${number}`, capacity: shape === 'Rectangle' ? 6 : 4,
      positionX: 60 + (index % 3) * 200, positionY: 60 + Math.floor(index / 3) * 170, width: shape === 'Rectangle' ? 150 : 100, height: 100, rotationDegrees: 0, shape, qrVersion: 1, publicCode: tableCode(slug, number),
    };
    state.tables.push(table);
  }

  const { menu, groups, categories, items } = seedMenu(tenantId, branchId, kitchen.id, bar.id);
  state.menus.push(menu);
  state.groups.push(...groups);
  state.categories.push(...categories);
  state.items.push(...items);

  state.printers.push({
    id: newId(), branchId, concurrencyToken: newId(), name: 'Mutfak Yazıcısı', host: '192.168.1.50', port: 9100, columns: 48, codePage: 'Pc857', stationIds: [kitchen.id, bar.id],
    printsUnassigned: true, printsBills: true, backupPrinterId: null, isActive: true,
  });
  state.bridges.push({ id: newId(), branchId, name: 'Kasa Bilgisayarı', isOnline: true, lastSeenAtUtc: at, createdAtUtc: at });
}

/** İlk açılışta bazı masalar dolu görünür; ekranlar boş başlamaz. */
function seedLiveTables(state: DemoState, branchId: string): void {
  const tables = state.tables.filter((t) => t.branchId === branchId);
  const waiter = state.staff.find((s) => s.role === 'Waiter')!;
  const item = (name: string) => state.items.find((i) => i.branchId === branchId && i.name === name)!;
  const line = (name: string, quantity: number, variantIndex?: number) => {
    const entry = item(name);
    return {
      menuItemId: entry.id, quantity, itemVariantId: variantIndex === undefined ? null : entry.variants![variantIndex]!.id, customerNote: null,
      selectedModifiers: (entry.modifierGroups ?? []).filter((g) => g.minSelections > 0).map((g) => ({ modifierGroupId: g.modifierGroupId, modifierOptionId: g.options![0]!.id })),
    };
  };
  const seat = (index: number, guests: number, minutesAgo: number, lines: ReturnType<typeof line>[]) => {
    const session = openSession(state, tables[index]!, guests, waiter.userId);
    const before = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
    session.openedAtUtc = session.createdAtUtc = session.activatedAtUtc = before(minutesAgo);
    if (lines.length === 0) return;
    const order = placeOrder(state, session, lines, 'Staff', newId());
    order.createdAtUtc = order.submittedAtUtc = before(minutesAgo / 3);
    for (const ticket of state.tickets.filter((t) => t.orderId === order.id)) ticket.createdAtUtc = order.createdAtUtc;
  };
  seat(1, 2, 12, [line('Izgara Köfte', 1, 0), line('Mercimek Çorbası', 2), line('Ayran', 2)]);
  seat(3, 4, 25, [line('Adana Kebap', 2), line('Levrek Izgara', 1), line('Ev Yapımı Limonata', 1, 1)]);
  seat(5, 3, 4, []);
  state.requests.push({
    id: newId(), tenantId: state.tenantId, branchId, diningSessionId: state.sessions[1]!.id, tableId: tables[3]!.id, tableNumber: tables[3]!.tableNumber,
    requestType: 'Water', status: 'Open', note: null, createdAtUtc: nowIso(), concurrencyToken: newId(),
  });
}

export function createSeed(): DemoState {
  const at = nowIso();
  const tenantId = newId();
  const brandId = newId();
  const state: DemoState = {
    version: STATE_VERSION, tenantId, brandId, branches: [], settings: [], hours: [],
    theme: {
      displayName: 'Demo Lezzet', logoUrl: null, faviconUrl: null, primaryColor: '#111827', primaryHoverColor: '#1f2937', secondaryColor: '#4b5563', accentColor: '#2563eb', surfaceColor: '#ffffff',
      backgroundColor: '#f9fafb', shellTitle: 'Yönetim Paneli', shellSubtitle: 'Demo Lezzet', footerText: 'Demo sürümü', footerBranchInfo: null, navigationOverrides: [], concurrencyToken: newId(),
    },
    tenantFlags: { flags: { ...FLAGS }, concurrencyToken: newId() }, branchFlags: [],
    areas: [], stations: [], tables: [], menus: [], categories: [], items: [], groups: [], availability: [], staff: [], sessions: [], requests: [], orders: [], tickets: [], bills: [], closedBills: [],
    dayClosings: [], printers: [], bridges: [],
    tenants: [], plans: [], audit: [], events: [], sequence: 0,
  };
  seedBranch(state, 'Kadıköy Şubesi', 'kadikoy', 10);
  seedBranch(state, 'Beşiktaş Şubesi', 'besiktas', 6);
  const branchId = state.branches[0]!.id;
  state.staff = DEMO_STAFF.map((s) => ({
    userId: newId(), email: s.email, role: s.role, branchId: s.role === 'RestaurantAdmin' ? null : branchId, status: 'Active', createdAtUtc: at, displayName: s.name,
    isInvitationPending: false, hasPin: Boolean(s.pin), pin: s.pin ?? null, concurrencyToken: newId(),
  }));
  seedLiveTables(state, branchId);
  seedHistory(state);
  return state;
}
