import { calculateLineItemFinancials, roundHalfUp, type BillDto, type DayReportDto, type PaymentMethod, type PaymentMethodTotalsDto } from '@restaurant-order/contracts';
import { DemoHttpError, find, omit } from './http';
import { emit, settingsOf } from './orders';
import { ClosedBill, DemoBill, DemoState, nowIso } from './state';

/** Tutarı paylara oranla böler; artan kuruşlar en büyük kalana gider ve toplam hep korunur. */
export function allocate(total: number, weights: number[]): number[] {
  const sum = weights.reduce((a, b) => a + b, 0);
  if (sum === 0) return weights.map(() => 0);
  const shares = weights.map((w) => Math.floor((total * w) / sum));
  const order = weights.map((w, i) => ({ i, rest: (total * w) % sum })).sort((a, b) => b.rest - a.rest || a.i - b.i);
  for (let left = total - shares.reduce((a, b) => a + b, 0), k = 0; left > 0; left--, k++) shares[order[k % order.length]!.i]! += 1;
  return shares;
}

const sum = <T>(list: T[], pick: (x: T) => number): number => list.reduce((total, x) => total + pick(x), 0);

export function billOf(state: DemoState, sessionId: string): DemoBill {
  let bill = state.bills.find((b) => b.sessionId === sessionId);
  if (!bill) {
    bill = { sessionId, discount: null, payments: [], usedKeys: [], online: [] };
    state.bills.push(bill);
  }
  return bill;
}

export function isFlagOn(state: DemoState, branchId: string, key: string): boolean {
  return state.branchFlags.find((b) => b.branchId === branchId)?.flags[key] ?? state.tenantFlags.flags[key] ?? false;
}

export function computeBill(state: DemoState, sessionId: string): BillDto {
  const session = find(state.sessions, sessionId, 'Oturum');
  const bill = billOf(state, sessionId);
  const orders = state.orders.filter((o) => o.diningSessionId === sessionId);
  const priced = orders.flatMap((order) => {
    const includesTax = sum(order.items, (i) => i.lineTotalMinorUnits) === order.subtotalMinorUnits + order.taxMinorUnits;
    const all = order.items.map((item) => ({ item, ...calculateLineItemFinancials({ ...item, taxRateBps: item.taxRateBasisPoints, pricesIncludeTax: includesTax }) }));
    const weight = (p: (typeof all)[number]) => p.netSubtotalMinorUnits + p.taxMinorUnits;
    const active = all.filter((p) => p.item.status !== 'Cancelled');
    const orderGross = sum(all, weight);
    const service = orderGross === 0 ? 0 : roundHalfUp(order.serviceChargeMinorUnits * sum(active, weight), orderGross);
    const shares = allocate(service, active.map(weight));
    return active.map((p, i) => ({ item: p.item, net: p.netSubtotalMinorUnits, tax: p.taxMinorUnits, service: shares[i]! }));
  });
  const gross = priced.map((p) => p.net + p.tax + p.service);
  const grossTotal = sum(gross, (g) => g);
  const value = bill.discount?.value ?? 0;
  const discount = bill.discount?.type === 'Percent' ? roundHalfUp(grossTotal * value, 10000) : bill.discount?.type === 'Amount' ? Math.min(value, grossTotal) : 0;
  const discounts = allocate(discount, gross);

  const lines = priced.map((p, i) => {
    const payable = gross[i]! - discounts[i]!;
    const [net, tax, service] = allocate(payable, [p.net, p.tax, p.service]) as [number, number, number];
    const units = allocate(payable, Array.from({ length: p.item.quantity }, () => 1));
    const paidQuantity = Math.min(p.item.quantity, sum(bill.payments.filter((x) => x.refundedAmountMinorUnits < x.amountMinorUnits), (x) => x.items.find((y) => y.orderItemId === p.item.id)?.quantity ?? 0));
    return { orderItemId: p.item.id, itemName: p.item.itemName, variantName: p.item.variantName, quantity: p.item.quantity, paidQuantity, payableMinorUnits: payable, remainingUnitAmounts: units.slice(paidQuantity), net, tax, service, rate: p.item.taxRateBasisPoints };
  });
  const total = grossTotal - discount;
  const paid = sum(bill.payments, (p) => p.amountMinorUnits - p.refundedAmountMinorUnits);
  const rates = [...new Set(lines.map((l) => l.rate))].sort((a, b) => a - b);
  const isClosed = session.status === 'Closed';
  return {
    diningSessionId: sessionId, tableNumber: state.tables.find((t) => t.id === session.tableId)?.tableNumber ?? '', sessionStatus: session.status, assignedWaiterId: session.assignedWaiterId,
    status: total === 0 && isClosed ? 'Voided' : paid >= total && total > 0 ? 'Paid' : paid > 0 ? 'PartiallyPaid' : 'Open', currency: settingsOf(state, session.branchId).currency,
    grossMinorUnits: grossTotal, discount: bill.discount, discountMinorUnits: discount, netMinorUnits: sum(lines, (l) => l.net), taxMinorUnits: sum(lines, (l) => l.tax), serviceChargeMinorUnits: sum(lines, (l) => l.service),
    totalMinorUnits: total, paidMinorUnits: paid, balanceMinorUnits: Math.max(0, total - paid),
    taxBreakdown: rates.map((rate) => ({ taxRateBasisPoints: rate, netMinorUnits: sum(lines.filter((l) => l.rate === rate), (l) => l.net), taxMinorUnits: sum(lines.filter((l) => l.rate === rate), (l) => l.tax) })),
    lines: lines.map((l) => omit(l, 'net', 'tax', 'service', 'rate')), payments: bill.payments,
    unservedItemCount: priced.filter((p) => p.item.status !== 'Served').length, tipsEnabled: isFlagOn(state, session.branchId, 'Tips'), splitEnabled: isFlagOn(state, session.branchId, 'SplitBilling'),
  };
}

export function announceBill(state: DemoState, bill: BillDto): BillDto {
  const session = find(state.sessions, bill.diningSessionId);
  emit(state, session.branchId, 'bill.updated', bill.diningSessionId, { dining_session_id: bill.diningSessionId, status: bill.status, balance_minor_units: bill.balanceMinorUnits, updated_at_utc: nowIso() });
  return bill;
}

/** Kapanan masayı raporlara yazar. */
export function archiveBill(state: DemoState, sessionId: string): void {
  const session = find(state.sessions, sessionId);
  const bill = computeBill(state, sessionId);
  const items = state.orders.filter((o) => o.diningSessionId === sessionId).flatMap((o) => o.items).filter((i) => i.status !== 'Cancelled');
  state.closedBills.push({
    branchId: session.branchId, closedAtUtc: nowIso(), waiterId: session.assignedWaiterId ?? null, isVoided: items.length === 0, gross: bill.grossMinorUnits, discount: bill.discountMinorUnits, net: bill.netMinorUnits, tax: bill.taxMinorUnits,
    service: bill.serviceChargeMinorUnits, total: bill.totalMinorUnits, items: items.map((i) => ({ name: i.itemName, quantity: i.quantity, amount: i.lineTotalMinorUnits })),
    payments: bill.payments.map((p) => ({ method: p.method, amount: p.amountMinorUnits, tip: p.tipMinorUnits, refunded: p.refundedAmountMinorUnits, refundedTip: p.refundedTipMinorUnits, toPool: p.tipDestination === 'Pool' })),
  });
}

export function paymentTotals(bills: ClosedBill[]): PaymentMethodTotalsDto[] {
  const payments = bills.flatMap((b) => b.payments);
  return (['Cash', 'ExternalPos', 'Online'] as PaymentMethod[]).map((method) => {
    const own = payments.filter((p) => p.method === method);
    const [collected, tips, refunded, refundedTips] = [sum(own, (p) => p.amount), sum(own, (p) => p.tip), sum(own, (p) => p.refunded), sum(own, (p) => p.refundedTip)];
    return { method, paymentCount: own.length, collectedMinorUnits: collected, tipsMinorUnits: tips, refundedMinorUnits: refunded, refundedTipsMinorUnits: refundedTips, netMinorUnits: collected + tips - refunded - refundedTips };
  }).filter((p) => p.paymentCount > 0);
}

export const taxLines = (bills: ClosedBill[]) => (bills.length === 0 ? [] : [{ taxRateBasisPoints: 1000, netMinorUnits: sum(bills, (b) => b.net), taxMinorUnits: sum(bills, (b) => b.tax) }]);

export function dayReport(state: DemoState, branchId: string, since: string | null): DayReportDto {
  const all = state.closedBills.filter((b) => b.branchId === branchId && (!since || b.closedAtUtc > since));
  const bills = all.filter((b) => !b.isVoided);
  const netTip = (p: ClosedBill['payments'][number]) => p.tip - p.refundedTip;
  const waiterTips = new Map<string, number>();
  for (const b of bills) if (b.waiterId) waiterTips.set(b.waiterId, (waiterTips.get(b.waiterId) ?? 0) + sum(b.payments.filter((p) => !p.toPool), netTip));
  return {
    currency: settingsOf(state, branchId).currency, closedBillCount: bills.length, voidedBillCount: all.length - bills.length, grossSalesMinorUnits: sum(bills, (b) => b.gross), discountsMinorUnits: sum(bills, (b) => b.discount),
    netSalesMinorUnits: sum(bills, (b) => b.net), taxMinorUnits: sum(bills, (b) => b.tax), serviceChargeMinorUnits: sum(bills, (b) => b.service), totalSalesMinorUnits: sum(bills, (b) => b.total), taxBreakdown: taxLines(bills), payments: paymentTotals(bills),
    waiterTips: [...waiterTips].filter(([, tips]) => tips > 0).map(([staffUserId, tipsMinorUnits]) => ({ staffUserId, tipsMinorUnits })), tipPoolMinorUnits: sum(bills.flatMap((b) => b.payments).filter((p) => p.toPool), netTip), tipPoolShares: [], cash: null,
  };
}

export function assertUnused(bill: DemoBill, key: string | null): boolean {
  if (!key) throw new DemoHttpError(400, 'Idempotency-Key gerekli.');
  if (bill.usedKeys.includes(key)) return false;
  bill.usedKeys.push(key);
  return true;
}
