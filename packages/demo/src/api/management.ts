import type { DashboardDto, FeatureFlagItemContract, SalesReportDto } from '@restaurant-order/contracts';
import { isFlagOn, paymentTotals, taxLines } from '../billing';
import { bump, bySortOrder, DemoHttpError, DemoRequest, find, omit, route, touch } from '../http';
import { emit, isItemAvailable, isOpenSession, settingsOf } from '../orders';
import { DemoState, newId, nowIso } from '../state';

const C = '/restaurant-config';
const CB = `${C}/branches/*`;
const SETTINGS = [
  'timezone', 'currency', 'defaultLocale', 'supportedLocales', 'pricesIncludeTax', 'defaultTaxRateBps', 'isServiceChargeEnabled', 'serviceChargeRateBps', 'isOrderTakingEnabled',
  'displayName', 'phoneNumber', 'email', 'address',
];

function themeDto(state: DemoState, branchId: string) {
  return {
    ...omit(state.theme, 'displayName', 'concurrencyToken'), tenantId: state.tenantId, brandId: state.brandId, branchId, brandDisplayName: state.theme.displayName, branchDisplayName: find(state.branches, branchId, 'Şube').name, hasBranchOverride: false, navigationConfigJson: null,
  };
}

const tenantFlagItems = (state: DemoState): FeatureFlagItemContract[] => Object.entries(state.tenantFlags.flags).map(([key, isEnabled]) => ({ key, isEnabled, source: 'TenantDefault' }));
const tenantFlagsDto = (state: DemoState) => ({ tenantId: state.tenantId, flags: tenantFlagItems(state), concurrencyToken: state.tenantFlags.concurrencyToken });

function branchFlags(state: DemoState, branchId: string) {
  let entry = state.branchFlags.find((b) => b.branchId === branchId);
  if (!entry) {
    entry = { branchId, flags: {}, concurrencyToken: newId() };
    state.branchFlags.push(entry);
  }
  return entry;
}

function overrideDto(state: DemoState, branchId: string) {
  const { flags, concurrencyToken } = branchFlags(state, branchId);
  return { tenantId: state.tenantId, branchId, overrides: Object.entries(flags).map(([key, isEnabled]) => ({ key, isEnabled, source: 'BranchOverride' })), concurrencyToken };
}

const setOverride = (flagsOf: (r: DemoRequest) => Record<string, boolean>) => (r: DemoRequest) => {
  const entry = branchFlags(r.state, r.params[0]!);
  touch(entry, r);
  entry.flags = flagsOf(r);
  return overrideDto(r.state, r.params[0]!);
};

function effectiveFlags({ state, params }: DemoRequest) {
  const branchId = params[0]!;
  const overrides = branchFlags(state, branchId).flags;
  const flags = tenantFlagItems(state).map((f) => ({ ...f, isEnabled: isFlagOn(state, branchId, f.key), source: f.key in overrides ? 'BranchOverride' : 'TenantDefault' }));
  return { tenantId: state.tenantId, branchId, flags, evaluatedFlags: Object.fromEntries(flags.map((f) => [f.key, f.isEnabled])) };
}

interface ListEntity { id: string; branchId: string; code: string; sortOrder: number; isActive: boolean; concurrencyToken: string }

/** Salon alanları ve hazırlık istasyonları aynı biçimde yönetilir. */
function listRoutes(path: string, key: 'areas' | 'stations', editKeys: string[]) {
  const all = ({ state, params }: DemoRequest) => (state[key] as ListEntity[]).filter((x) => x.branchId === params[0]).sort(bySortOrder);
  const at = (r: DemoRequest) => find(all(r), r.params[1]);
  const values = (body: Record<string, unknown>) => Object.fromEntries(editKeys.map((k) => [k, body[k]]));
  const setActive = (isActive: boolean) => (r: DemoRequest) => {
    const entity = at(r);
    touch(entity, r);
    return Object.assign(entity, { isActive });
  };
  const base = `${CB}/${path}`;
  return [
    route('GET', base, all),
    route('POST', `${base}/reorder`, (r) => {
      const list = all(r);
      (r.body.items as { id: string }[]).forEach((x, sortOrder) => {
        const entity = find(list, x.id);
        entity.sortOrder = sortOrder;
        bump(entity);
      });
      return all(r);
    }),
    route('POST', base, (r) => {
      if (all(r).some((x) => x.code === r.body.code)) throw new DemoHttpError(409, 'Bu kod kullanılıyor.');
      const at = nowIso();
      const entity = { ...values(r.body), code: r.body.code, id: newId(), tenantId: r.state.tenantId, branchId: r.params[0]!, sortOrder: all(r).length, isActive: true, createdAtUtc: at, updatedAtUtc: at, concurrencyToken: newId() };
      (r.state[key] as ListEntity[]).push(entity);
      return entity;
    }),
    route('PUT', `${base}/*`, (r) => {
      const entity = at(r);
      touch(entity, r);
      return Object.assign(entity, values(r.body));
    }),
    route('POST', `${base}/*/activate`, setActive(true)),
    route('POST', `${base}/*/deactivate`, setActive(false)),
  ];
}

const localDate = (value: string | Date): string => {
  const d = new Date(value);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const sum = <T>(list: T[], pick: (x: T) => number): number => list.reduce((total, x) => total + pick(x), 0);

export function salesReport(state: DemoState, branchId: string, from: string, to: string): SalesReportDto {
  const bills = state.closedBills.filter((b) => b.branchId === branchId && !b.isVoided && localDate(b.closedAtUtc) >= from && localDate(b.closedAtUtc) <= to);
  const total = sum(bills, (b) => b.total);
  const days: SalesReportDto['days'] = [];
  for (const day = new Date(`${from}T12:00:00`); localDate(day) <= to; day.setDate(day.getDate() + 1)) {
    const date = localDate(day);
    const own = bills.filter((b) => localDate(b.closedAtUtc) === date);
    days.push({ date, billCount: own.length, totalSalesMinorUnits: sum(own, (b) => b.total) });
  }
  const items = new Map<string, { itemName: string; quantity: number; listAmountMinorUnits: number }>();
  for (const { name, quantity, amount } of bills.flatMap((b) => b.items)) {
    const entry = items.get(name) ?? { itemName: name, quantity: 0, listAmountMinorUnits: 0 };
    items.set(name, { itemName: name, quantity: entry.quantity + quantity, listAmountMinorUnits: entry.listAmountMinorUnits + amount });
  }
  const hours = Array.from({ length: 24 }, (_, hour) => {
    const own = bills.filter((b) => new Date(b.closedAtUtc).getHours() === hour);
    return { hour, billCount: own.length, totalSalesMinorUnits: sum(own, (b) => b.total) };
  });
  return {
    currency: settingsOf(state, branchId).currency, from, to, billCount: bills.length, grossSalesMinorUnits: sum(bills, (b) => b.gross), discountsMinorUnits: sum(bills, (b) => b.discount),
    netSalesMinorUnits: sum(bills, (b) => b.net), taxMinorUnits: sum(bills, (b) => b.tax), serviceChargeMinorUnits: sum(bills, (b) => b.service), totalSalesMinorUnits: total,
    averageBillMinorUnits: bills.length ? Math.round(total / bills.length) : 0, taxBreakdown: taxLines(bills), payments: paymentTotals(bills), days, hours: hours.filter((h) => h.billCount > 0),
    topItems: [...items.values()].sort((a, b) => b.quantity - a.quantity).slice(0, 10), otherCurrencyBillCount: 0,
  };
}

function dashboard({ state, params }: DemoRequest): DashboardDto {
  const branchId = params[0]!;
  const sessions = state.sessions.filter((s) => s.branchId === branchId && isOpenSession(s));
  const today = localDate(new Date());
  return {
    generatedAtUtc: nowIso(), openTableCount: sessions.length, billRequestedTableCount: sessions.filter((s) => s.status === 'BillRequested').length,
    tableCount: state.tables.filter((t) => t.branchId === branchId && t.isActive).length,
    queues: (['Kitchen', 'Bar'] as const).map((queue) => {
      const waiting = state.tickets.filter((t) => t.branchId === branchId && t.queue === queue && (t.status === 'Queued' || t.status === 'Acknowledged'));
      const oldest = Math.min(Date.now(), ...waiting.map((t) => Date.parse(t.createdAtUtc)));
      return { queue, waitingTicketCount: waiting.length, oldestWaitMinutes: Math.floor((Date.now() - oldest) / 60_000), averagePreparationMinutes: null };
    }),
    outOfStockItemCount: state.items.filter((i) => i.branchId === branchId && i.isActive && !isItemAvailable(state, i.id)).length, today: salesReport(state, branchId, today, today),
  };
}

export const managementRoutes = [
  route('GET', `${C}/branches`, ({ state }) => state.branches.map((b) => ({ ...b, brandId: state.brandId, isActive: true, status: 'Active', currency: settingsOf(state, b.id).currency }))),
  route('GET', `${CB}/theme`, ({ state, params }) => themeDto(state, params[0]!)),
  route('GET', `${C}/brands/*/theme`, ({ state }) => state.theme),
  route('PUT', `${C}/brands/*/theme`, (r) => {
    touch(r.state.theme, r);
    return Object.assign(r.state.theme, omit(r.body, 'concurrencyToken'));
  }),
  route('GET', `${CB}/settings`, ({ state, params }) => settingsOf(state, params[0]!)),
  route('PUT', `${CB}/settings`, (r) => {
    const settings = settingsOf(r.state, r.params[0]!);
    touch(settings, r);
    Object.assign(settings, Object.fromEntries(SETTINGS.filter((k) => r.body[k] !== undefined).map((k) => [k, r.body[k]])));
    emit(r.state, settings.branchId, 'catalog.policy_invalidated', settings.branchId, { policy_fingerprint: null, reason: 'settings', invalidated_at_utc: nowIso() });
    return settings;
  }),
  route('GET', `${CB}/operating-hours`, ({ state, params }) => state.hours.find((h) => h.branchId === params[0])),
  route('PUT', `${CB}/operating-hours`, (r) => {
    const hours = r.state.hours.find((h) => h.branchId === r.params[0])!;
    touch(hours, r);
    return Object.assign(hours, { days: r.body.days });
  }),
  ...listRoutes('dining-areas', 'areas', ['name', 'areaType']),
  ...listRoutes('stations', 'stations', ['displayName', 'stationType']),

  route('GET', `${CB}/features/effective`, effectiveFlags),
  route('GET', `${CB}/features/override`, ({ state, params }) => overrideDto(state, params[0]!)),
  route('PUT', `${CB}/features/override`, setOverride((r) => ({ ...r.body.flags }))),
  route('DELETE', `${CB}/features/override`, setOverride(() => ({}))),
  route('GET', `${C}/tenant/features`, ({ state }) => tenantFlagsDto(state)),
  route('PUT', `${C}/tenant/features`, (r) => {
    touch(r.state.tenantFlags, r);
    Object.assign(r.state.tenantFlags.flags, r.body.flags);
    return tenantFlagsDto(r.state);
  }),

  route('GET', '/reports/branches', ({ state, query }) => state.branches.map((b) => {
    const { currency, billCount, totalSalesMinorUnits, averageBillMinorUnits } = salesReport(state, b.id, query.get('from')!, query.get('to')!);
    return { branchId: b.id, branchName: b.name, currency, billCount, totalSalesMinorUnits, averageBillMinorUnits };
  })),
  route('GET', '/reports/branches/*/dashboard', dashboard),
  route('GET', '/reports/branches/*/sales', ({ state, params, query }) => salesReport(state, params[0]!, query.get('from')!, query.get('to')!)),
];
