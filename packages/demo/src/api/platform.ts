import type { PlatformTenantDto, SubscriptionPlanDto, TenantStatus } from '@restaurant-order/contracts';
import { DemoHttpError, DemoRequest, find, route, touch } from '../http';
import { isOpenSession } from '../orders';
import { DemoState, newId, nowIso } from '../state';

const PAGE_SIZE = 20;
const STATUS_EVENTS: Record<TenantStatus, string> = { Active: 'tenant_activated', Suspended: 'tenant_suspended', Closed: 'tenant_closed' };

function audit(r: DemoRequest, eventType: string, tenant: PlatformTenantDto | null, details: Record<string, unknown> | null = null): void {
  r.state.audit.push({
    id: newId(), source: 'Platform', eventType, createdAtUtc: nowIso(), tenantId: tenant?.id ?? null, tenantName: tenant?.name ?? null, actorEmail: r.identity.email, ipAddress: null, detailsJson: details && JSON.stringify(details),
  });
}

/** Yalnızca demo işletmesinin masaları gerçekten açıktır; diğerleri örnek sayılardır. */
const tenantDto = (state: DemoState, t: PlatformTenantDto): PlatformTenantDto => (t.id === state.tenantId ? { ...t, openTables: state.sessions.filter(isOpenSession).length } : t);
const planDto = (state: DemoState, p: SubscriptionPlanDto): SubscriptionPlanDto => ({ ...p, activeTenants: state.tenants.filter((t) => t.planId === p.id && t.status === 'Active').length });

function assignPlan(state: DemoState, tenant: PlatformTenantDto, planId: string | null | undefined): void {
  const plan = planId ? find(state.plans, planId, 'Plan') : null;
  Object.assign(tenant, { planId: plan?.id ?? null, planName: plan?.name ?? null });
}

function savePlan(r: DemoRequest): SubscriptionPlanDto {
  const { name, monthlyFeeMinorUnits, currency, commissionBasisPoints, fixedFeeMinorUnits, isActive } = r.body;
  const values = { name, monthlyFeeMinorUnits, currency, commissionBasisPoints, fixedFeeMinorUnits, isActive };
  const existing = r.params[0] ? find(r.state.plans, r.params[0], 'Plan') : null;
  if (r.state.plans.some((p) => p.name === name && p.id !== existing?.id)) throw new DemoHttpError(409, 'Bu adda plan var.');
  if (existing) touch(existing, r);
  const plan = existing ? Object.assign(existing, values) : { ...values, id: newId(), concurrencyToken: newId(), activeTenants: 0 };
  if (!existing) r.state.plans.push(plan);
  for (const tenant of r.state.tenants.filter((t) => t.planId === plan.id)) tenant.planName = plan.name;
  audit(r, existing ? 'plan_updated' : 'plan_created', null, { name });
  return planDto(r.state, plan);
}

function revenue({ state, query }: DemoRequest) {
  const month = `${query.get('year')}-${String(query.get('month')).padStart(2, '0')}`;
  const bills = state.closedBills.filter((b) => !b.isVoided && b.closedAtUtc.startsWith(month));
  const online = bills.flatMap((b) => b.payments).filter((p) => p.method === 'Online');
  const volume = online.reduce((sum, p) => sum + p.amount - p.refunded, 0);
  const owner = find(state.tenants, state.tenantId);
  const feeOf = (planId?: string | null) => state.plans.find((p) => p.id === planId);
  const row = { tenantId: owner.id, tenantName: owner.name, currency: 'TRY' };
  const commission = Math.round((volume * (feeOf(owner.planId)?.commissionBasisPoints ?? 0)) / 10000);
  return {
    month, monthlyPlanFees: [{ currency: 'TRY', amountMinorUnits: state.tenants.filter((t) => t.status === 'Active').reduce((sum, t) => sum + (feeOf(t.planId)?.monthlyFeeMinorUnits ?? 0), 0) }],
    volumes: bills.length ? [{ ...row, billCount: bills.length, volumeMinorUnits: bills.reduce((sum, b) => sum + b.total, 0) }] : [],
    commissions: online.length ? [{ ...row, paymentCount: online.length, volumeMinorUnits: volume, commissionMinorUnits: commission }] : [],
  };
}

function auditPage({ state, query }: DemoRequest) {
  const [tenantId, type, actor, before] = ['tenantId', 'eventType', 'actor', 'before'].map((k) => query.get(k) || null);
  const all = state.audit
    .filter((e) => (!tenantId || e.tenantId === tenantId) && (!type || e.eventType === type) && (!actor || e.actorEmail?.includes(actor.toLowerCase())) && (!before || e.createdAtUtc < before))
    .sort((a, b) => b.createdAtUtc.localeCompare(a.createdAtUtc));
  return { items: all.slice(0, 50), hasMore: all.length > 50 };
}

const health = () => ({
  checkedAtUtc: nowIso(), databaseMilliseconds: 2, isRedisHealthy: true, redisMilliseconds: 1,
  queues: (['Events', 'Push', 'Identity', 'Printing'] as const).map((queue) => ({ queue, pending: 0, failed: 0 })),
  instance: {
    slot: 'demo', startedAtUtc: new Date(Date.now() - 86_400_000).toISOString(), staffConnections: 4, customerConnections: 7,
    minutes: Array.from({ length: 30 }, (_, i) => ({ minuteUtc: new Date(Date.now() - (29 - i) * 60_000).toISOString(), requests: 40 + ((i * 17) % 35), serverErrors: 0 })),
  },
});

const guarded = (method: string, path: string, handle: (r: DemoRequest) => unknown) =>
  route(method, `/platform${path}`, (r) => {
    if (r.identity.role !== 'SuperAdmin') throw new DemoHttpError(401, 'Platform oturumu yok.');
    return handle(r);
  });

export const platformRoutes = [
  guarded('GET', '/tenants', ({ state, query }) => {
    const search = (query.get('search') ?? '').toLocaleLowerCase('tr-TR');
    const status = query.get('status');
    const all = state.tenants.filter((t) => (!status || t.status === status) && (t.name.toLocaleLowerCase('tr-TR').includes(search) || t.slug.includes(search)));
    const page = Math.max(1, Number(query.get('page') ?? 1));
    return { items: all.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE).map((t) => tenantDto(state, t)), totalCount: all.length, page, pageSize: PAGE_SIZE };
  }),
  guarded('POST', '/tenants', (r) => {
    const { state, body } = r;
    if (state.tenants.some((t) => t.slug === body.slug)) throw new DemoHttpError(409, 'Bu kod kullanılıyor.');
    const tenant: PlatformTenantDto = { id: newId(), name: body.name, slug: body.slug, status: 'Active', createdAtUtc: nowIso(), concurrencyToken: newId(), activeBranches: 1, openTables: 0 };
    assignPlan(state, tenant, body.planId);
    state.tenants.push(tenant);
    audit(r, 'tenant_created', tenant);
    return tenant;
  }),
  guarded('PUT', '/tenants/*/status', (r) => {
    const tenant = find(r.state.tenants, r.params[0], 'İşletme');
    touch(tenant, r);
    tenant.status = r.body.status;
    audit(r, STATUS_EVENTS[tenant.status], tenant, { reason: r.body.reason });
    return tenantDto(r.state, tenant);
  }),
  guarded('PUT', '/tenants/*/plan', (r) => {
    const tenant = find(r.state.tenants, r.params[0], 'İşletme');
    assignPlan(r.state, tenant, r.body.planId);
    audit(r, 'tenant_plan_changed', tenant, { plan: tenant.planName });
    return tenantDto(r.state, tenant);
  }),
  guarded('POST', '/tenants/*/admin-invitation', (r) => {
    audit(r, 'tenant_admin_invited', find(r.state.tenants, r.params[0], 'İşletme'));
    return undefined;
  }),
  guarded('GET', '/plans', ({ state }) => state.plans.map((p) => planDto(state, p))),
  guarded('POST', '/plans', savePlan),
  guarded('PUT', '/plans/*', savePlan),
  guarded('GET', '/revenue', revenue),
  guarded('GET', '/audit', auditPage),
  guarded('GET', '/health', health),
];
