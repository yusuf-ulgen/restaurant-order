import {
  calculateLineItemFinancials, calculateOrderTotals, type DiningSessionDto, type RealtimeEventType, type StaffOrderItemRequest, type StaffOrderResponseDto,
} from '@restaurant-order/contracts';
import { bump, DemoHttpError, find } from './http';
import { DemoOrderItem, DemoState, DemoTicket, newId, nowIso } from './state';

export function settingsOf(state: DemoState, branchId: string) {
  const settings = state.settings.find((s) => s.branchId === branchId);
  if (!settings) throw new DemoHttpError(404, 'Şube bulunamadı.');
  return settings;
}

/** Fiyat politikası değişince müşteriye tutarın değiştiği söylenir. */
export function policyFingerprint(state: DemoState, branchId: string): string {
  const s = settingsOf(state, branchId);
  return [s.currency, s.pricesIncludeTax, s.defaultTaxRateBps, s.isServiceChargeEnabled, s.serviceChargeRateBps].join('|').toLowerCase();
}

/** Açık ekranlara giden olay. Son 200 olay saklanır; ekranlar canlı bağlantıdan okur. */
export function emit(state: DemoState, branchId: string, type: RealtimeEventType, aggregateId: string, data: Record<string, unknown>): void {
  state.sequence += 1;
  state.events.push({
    event_id: newId(), event_type: type, schema_version: 1, occurred_at_utc: nowIso(), tenant_id: state.tenantId, branch_id: branchId, aggregate_id: aggregateId, sequence_number: state.sequence, data,
  });
  if (state.events.length > 200) state.events.splice(0, state.events.length - 200);
}

export const isOpenSession = (s: DiningSessionDto): boolean => s.status !== 'Closed';

export function openSession(state: DemoState, table: { id: string; branchId: string; isActive: boolean }, guestCount: number, waiterId: string | null): DiningSessionDto {
  if (!table.isActive) throw new DemoHttpError(400, 'Masa kullanım dışı (inactive).', undefined, 'Table Inactive');
  if (state.sessions.some((s) => s.tableId === table.id && isOpenSession(s))) throw new DemoHttpError(409, 'Bu masada zaten açık bir oturum var.');
  const at = nowIso();
  const session: DiningSessionDto = {
    id: newId(), tenantId: state.tenantId, branchId: table.branchId, tableId: table.id, status: 'Active', guestCount, assignedWaiterId: waiterId,
    openedAtUtc: at, activatedAtUtc: at, concurrencyToken: newId(), createdAtUtc: at, updatedAtUtc: at,
  };
  state.sessions.push(session);
  return session;
}

const problem = (code: string, detail: string, status = 409) => new DemoHttpError(status, detail, code);

export function isItemAvailable(state: DemoState, itemId: string, variantId: string | null = null): boolean {
  return !state.availability.some((a) => a.menuItemId === itemId && a.itemVariantId === variantId && !a.isAvailable);
}

function priceLine(state: DemoState, branchId: string, line: StaffOrderItemRequest, taxRateBps: number): DemoOrderItem {
  const item = state.items.find((i) => i.id === line.menuItemId && i.branchId === branchId && i.isActive);
  if (!item) throw problem('ITEM_NOT_ACTIVE', 'Ürün satışta değil.');
  if (!isItemAvailable(state, item.id)) throw problem('ITEM_OUT_OF_STOCK', `${item.name} tükendi.`);
  const variants = (item.variants ?? []).filter((v) => v.isActive);
  const variant = variants.find((v) => v.id === line.itemVariantId);
  if (variants.length > 0 ? !variant : Boolean(line.itemVariantId)) throw problem('INVALID_VARIANT', 'Porsiyon seçin.', 400);

  const selected = line.selectedModifiers ?? [];
  const modifiers = (item.modifierGroups ?? []).filter((g) => g.isActive).flatMap((group) => {
    const options = selected.filter((m) => m.modifierGroupId === group.modifierGroupId).map((m) => group.options?.find((o) => o.id === m.modifierOptionId && o.isActive));
    if (options.length < group.minSelections || options.length > group.maxSelections || options.includes(undefined)) throw problem('INVALID_MODIFIER_SELECTION', `${group.name} seçimi geçersiz.`, 400);
    return options.map((o) => ({ id: newId(), modifierGroupId: group.modifierGroupId, modifierGroupName: group.name, modifierOptionId: o!.id, modifierOptionName: o!.name, priceDeltaMinorUnits: o!.priceDeltaMinorUnits }));
  });
  if (modifiers.length !== selected.length) throw problem('INVALID_MODIFIER_SELECTION', 'Seçenek bu ürüne ait değil.', 400);

  const unitPriceMinorUnits = variant?.absolutePriceMinorUnits ?? item.basePriceMinorUnits;
  const modifierTotalMinorUnits = modifiers.reduce((sum, m) => sum + m.priceDeltaMinorUnits, 0);
  const expected = line.clientExpectedUnitPriceMinorUnits;
  if (expected != null && expected !== unitPriceMinorUnits + modifierTotalMinorUnits) throw problem('ORDER_PRICE_CHANGED', 'Fiyat değişti.');
  return {
    id: newId(), menuItemId: item.id, itemVariantId: variant?.id ?? null, itemName: item.name, variantName: variant?.name ?? null, quantity: line.quantity, customerNote: line.customerNote?.trim() || null,
    preparationStationId: item.preparationStationId ?? null, unitPriceMinorUnits, modifierTotalMinorUnits, lineTotalMinorUnits: (unitPriceMinorUnits + modifierTotalMinorUnits) * line.quantity,
    taxRateBasisPoints: taxRateBps, status: 'Submitted', createdAtUtc: nowIso(), modifiers,
  };
}

function createTickets(state: DemoState, order: StaffOrderResponseDto): void {
  const byStation = new Map<string | null, DemoOrderItem[]>();
  for (const item of order.items) byStation.set(item.preparationStationId ?? null, [...(byStation.get(item.preparationStationId ?? null) ?? []), item]);
  for (const [stationId, items] of byStation) {
    state.tickets.push({
      id: newId(), branchId: order.branchId, orderId: order.id, tableId: order.tableId, stationId, status: 'Queued', recallCount: 0, concurrencyToken: newId(), createdAtUtc: order.createdAtUtc,
      queue: state.stations.find((s) => s.id === stationId)?.stationType === 'Bar' ? 'Bar' : 'Kitchen', itemIds: items.map((i) => i.id),
    });
  }
}

export function placeOrder(
  state: DemoState, session: DiningSessionDto, lines: StaffOrderItemRequest[], source: 'Customer' | 'Staff', key: string, expected?: { fingerprint?: string; total?: number }
): StaffOrderResponseDto {
  const replay = state.orders.find((o) => o.diningSessionId === session.id && o.idempotencyKey === key);
  if (replay) return replay;
  const settings = settingsOf(state, session.branchId);
  if (session.status !== 'Active') throw problem('SESSION_NOT_ACTIVE', 'Masa oturumu aktif değil veya hesap istendi.');
  if (!settings.isOrderTakingEnabled) throw problem('ORDER_TAKING_DISABLED', 'Şube şu anda sipariş almıyor.');
  if (!lines?.length) throw problem('EMPTY_ORDER', 'Sepet boş.', 400);
  if (expected?.fingerprint && expected.fingerprint.toLowerCase() !== policyFingerprint(state, session.branchId)) throw problem('ORDER_PRICING_POLICY_CHANGED', 'Fiyat politikası değişti.');

  const items = lines.map((l) => priceLine(state, session.branchId, l, settings.defaultTaxRateBps));
  const financials = items.map((i) => calculateLineItemFinancials({ ...i, taxRateBps: i.taxRateBasisPoints, pricesIncludeTax: settings.pricesIncludeTax }));
  const subtotalMinorUnits = financials.reduce((sum, f) => sum + f.netSubtotalMinorUnits, 0);
  const taxMinorUnits = financials.reduce((sum, f) => sum + f.taxMinorUnits, 0);
  const totals = calculateOrderTotals({ netSubtotalMinorUnits: subtotalMinorUnits, taxTotalMinorUnits: taxMinorUnits, isServiceChargeEnabled: settings.isServiceChargeEnabled, serviceChargeRateBps: settings.serviceChargeRateBps });
  if (expected?.total !== undefined && expected.total !== totals.grandTotalMinorUnits) throw problem('ORDER_TOTAL_CHANGED', 'Toplam değişti.');

  const at = nowIso();
  const order: StaffOrderResponseDto = {
    id: newId(), tenantId: state.tenantId, branchId: session.branchId, diningSessionId: session.id, tableId: session.tableId,
    roundNumber: state.orders.filter((o) => o.diningSessionId === session.id).length + 1, orderSource: source, status: 'Submitted', currency: settings.currency,
    subtotalMinorUnits, taxMinorUnits, serviceChargeMinorUnits: totals.serviceChargeMinorUnits, totalMinorUnits: totals.grandTotalMinorUnits, idempotencyKey: key, concurrencyToken: newId(), createdAtUtc: at, submittedAtUtc: at, items,
  };
  state.orders.push(order);
  createTickets(state, order);
  emit(state, order.branchId, 'order.created', order.id, {
    order_id: order.id, dining_session_id: session.id, table_id: session.tableId, round_number: order.roundNumber, order_source: source, item_count: items.length, currency: order.currency, created_at_utc: at,
  });
  return order;
}

const PROGRESS = ['Submitted', 'InPreparation', 'Ready', 'Served'];

/** Siparişin durumu, iptal edilmemiş kalemlerin en gerideki durumudur. */
function syncOrder(order: StaffOrderResponseDto): void {
  const open = order.items.filter((i) => i.status !== 'Cancelled');
  order.status = open.length === 0 ? 'Cancelled' : open.some((i) => i.status === 'InPreparation') ? 'InPreparation' : PROGRESS[Math.min(...open.map((i) => PROGRESS.indexOf(i.status)))]!;
  bump(order);
}

/** Fiş, kalemleri bitince kapanır. */
export function syncTicket(state: DemoState, ticket: DemoTicket): void {
  const statuses = ticketItems(state, ticket).map((i) => i.status);
  const open = statuses.filter((s) => s !== 'Cancelled');
  if (open.length === 0) ticket.status = 'Cancelled';
  else if (open.every((s) => s === 'Served')) ticket.status = 'Completed';
  else if (open.every((s) => s === 'Ready' || s === 'Served')) {
    ticket.status = 'Ready';
    ticket.readyAtUtc ??= nowIso();
  } else if (open.some((s) => s !== 'Submitted')) ticket.status = 'Acknowledged';
  bump(ticket);
}

export const ticketItems = (state: DemoState, ticket: DemoTicket): DemoOrderItem[] =>
  find(state.orders, ticket.orderId).items.filter((i) => ticket.itemIds.includes(i.id));

export function setItemStatus(state: DemoState, order: StaffOrderResponseDto, item: DemoOrderItem, status: 'InPreparation' | 'Ready' | 'Served' | 'Cancelled'): void {
  item.status = status;
  item.updatedAtUtc = nowIso();
  syncOrder(order);
  const ticket = state.tickets.find((t) => t.itemIds.includes(item.id));
  if (ticket) syncTicket(state, ticket);
  emit(state, order.branchId, 'order.item_status_changed', order.id, { order_id: order.id, dining_session_id: order.diningSessionId, item_id: item.id, new_status: status, changed_at_utc: item.updatedAtUtc });
}
