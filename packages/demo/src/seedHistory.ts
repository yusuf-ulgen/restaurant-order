import { calculateLineItemFinancials } from '@restaurant-order/contracts';
import { ClosedBill, DemoState, newId } from './state';

const DAY = 86_400_000;

/** Tohumlu üreteç: raporlar her sıfırlamada aynı biçimde dolar. */
function random(seed: number): () => number {
  let value = seed;
  return () => {
    value = (value * 48271) % 2147483647;
    return value / 2147483647;
  };
}

/** Son 30 günün kapanmış hesapları: raporlar ve platform gelir ekranı boş kalmasın diye. */
function seedBills(state: DemoState): void {
  const next = random(20261217);
  const waiterId = state.staff.find((s) => s.role === 'Waiter')!.userId;
  state.branches.forEach((branch, branchIndex) => {
    const items = state.items.filter((i) => i.branchId === branch.id);
    for (let day = 30; day >= 1; day--) {
      const count = 4 + Math.floor(next() * 5) - branchIndex;
      for (let n = 0; n < count; n++) {
        const closed = new Date(Date.now() - day * DAY);
        closed.setHours(12 + Math.floor(next() * 10), Math.floor(next() * 60), 0, 0);
        const lines = Array.from({ length: 2 + Math.floor(next() * 3) }, () => {
          const item = items[Math.floor(next() * items.length)]!;
          const quantity = 1 + Math.floor(next() * 2);
          return { name: item.name, quantity, amount: item.basePriceMinorUnits * quantity };
        });
        const gross = lines.reduce((sum, l) => sum + l.amount, 0);
        const { netSubtotalMinorUnits: net, taxMinorUnits: tax } = calculateLineItemFinancials({ unitPriceMinorUnits: gross, modifierTotalMinorUnits: 0, quantity: 1, taxRateBps: 1000, pricesIncludeTax: true });
        const isCard = next() > 0.35;
        const bill: ClosedBill = {
          branchId: branch.id, closedAtUtc: closed.toISOString(), waiterId, isVoided: false, gross, discount: 0, net, tax, service: 0, total: gross, items: lines,
          payments: [{ method: isCard ? 'ExternalPos' : 'Cash', amount: gross, tip: isCard ? Math.round(gross * 0.05) : 0, refunded: 0, refundedTip: 0, toPool: false }],
        };
        state.closedBills.push(bill);
      }
    }
  });
}

export function seedHistory(state: DemoState): void {
  seedBills(state);
  const created = new Date(Date.now() - 120 * DAY).toISOString();
  const plan = (name: string, fee: number, bps: number) => ({ id: newId(), name, monthlyFeeMinorUnits: fee, currency: 'TRY', commissionBasisPoints: bps, fixedFeeMinorUnits: 0, isActive: true, concurrencyToken: newId(), activeTenants: 0 });
  const [starter, pro] = [plan('Başlangıç', 99000, 150), plan('Profesyonel', 249000, 90)];
  state.plans.push(starter, pro);
  const tenant = (id: string, name: string, slug: string, branches: number, openTables: number, planId: string, status: 'Active' | 'Suspended' = 'Active') =>
    state.tenants.push({ id, name, slug, status, createdAtUtc: created, concurrencyToken: newId(), activeBranches: branches, openTables, planId, planName: state.plans.find((p) => p.id === planId)!.name });
  tenant(state.tenantId, 'Demo Lezzet', 'demo-lezzet', 2, 3, pro.id);
  tenant(newId(), 'Örnek Kahve', 'ornek-kahve', 1, 5, starter.id);
  tenant(newId(), 'Deneme Pizza', 'deneme-pizza', 3, 0, starter.id, 'Suspended');

  const event = (eventType: string, daysAgo: number, tenantIndex: number | null, details: Record<string, unknown> | null = null) => {
    const owner = tenantIndex === null ? null : state.tenants[tenantIndex]!;
    state.audit.push({
      id: newId(), source: 'Platform', eventType, createdAtUtc: new Date(Date.now() - daysAgo * DAY).toISOString(), tenantId: owner?.id ?? null, tenantName: owner?.name ?? null,
      actorEmail: 'super@demo.local', ipAddress: '203.0.113.10', detailsJson: details && JSON.stringify(details),
    });
  };
  event('tenant_suspended', 2, 2, { reason: 'Ödeme bekleniyor' });
  event('tenant_plan_changed', 9, 0, { plan: 'Profesyonel' });
  event('tenant_created', 120, 1);
  event('tenant_created', 120, 0);
}
