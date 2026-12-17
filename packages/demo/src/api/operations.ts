import type { KdsTicketDto, PrintJobDto, PrintJobKind } from '@restaurant-order/contracts';
import { allocate, announceBill, assertUnused, billOf, computeBill, dayReport } from '../billing';
import { DemoHttpError, DemoRequest, find, omit, route, touch } from '../http';
import { emit, isItemAvailable, isOpenSession, setItemStatus, syncTicket, ticketItems } from '../orders';
import { DemoState, DemoTicket, newId, nowIso } from '../state';
import { requireApproval } from './staff';

const K = '/kds/branches/*';
const S = '/floor/branches/*/sessions/*';
const P = '/printing/branches/*';
const D = '/billing/branches/*/day-closings';

function ticketDto(state: DemoState, t: DemoTicket): KdsTicketDto {
  const order = find(state.orders, t.orderId);
  const session = find(state.sessions, order.diningSessionId);
  return {
    ...omit(t, 'itemIds', 'branchId'), tableNumber: find(state.tables, t.tableId).tableNumber, roundNumber: order.roundNumber, orderSource: order.orderSource,
    stationName: state.stations.find((s) => s.id === t.stationId)?.displayName ?? null, waiterName: state.staff.find((s) => s.userId === session.assignedWaiterId)?.displayName ?? null,
    items: ticketItems(state, t).map((i) => ({
      id: i.id, menuItemId: i.menuItemId, itemName: i.itemName, variantName: i.variantName, quantity: i.quantity, customerNote: i.customerNote, status: i.status,
      modifiers: i.modifiers.map((m) => ({ groupName: m.modifierGroupName, optionName: m.modifierOptionName })),
    })),
  };
}

const ACTIONS = {
  acknowledge: { from: ['Submitted'], to: 'InPreparation' },
  ready: { from: ['Submitted', 'InPreparation'], to: 'Ready' },
  recall: { from: ['Ready'], to: 'InPreparation' },
} as const;

function ticketAction(action: keyof typeof ACTIONS) {
  return (r: DemoRequest) => {
    const { state } = r;
    const ticket = find(state.tickets, r.params[1], 'Fiş');
    touch(ticket, r);
    const { from, to } = ACTIONS[action];
    const items = ticketItems(state, ticket).filter((i) => (from as readonly string[]).includes(i.status) && (!r.body.itemId || i.id === r.body.itemId));
    if (items.length === 0) throw new DemoHttpError(409, 'Fiş bu sırada değişti.');
    const order = find(state.orders, ticket.orderId);
    for (const item of items) setItemStatus(state, order, item, to);
    if (action === 'acknowledge') ticket.acknowledgedAtUtc ??= nowIso();
    if (action === 'recall') Object.assign(ticket, { recallCount: ticket.recallCount + 1, lastRecalledAtUtc: nowIso(), readyAtUtc: null });
    syncTicket(state, ticket);
    emit(state, ticket.branchId, 'kds.ticket_bumped', ticket.id, { ticket_id: ticket.id, table_id: ticket.tableId, station: ticket.queue, bumped_at_utc: nowIso() });
    return ticketDto(state, ticket);
  };
}

function stockItems({ state, params, query }: DemoRequest) {
  const isBar = query.get('queue') === 'Bar';
  const stations = state.stations.filter((s) => (s.stationType === 'Bar') === isBar).map((s) => s.id);
  return state.items
    .filter((i) => i.branchId === params[0] && i.isActive && (i.preparationStationId ? stations.includes(i.preparationStationId) : !isBar))
    .map((i) => ({
      menuId: i.menuId, menuItemId: i.id, itemName: i.name, categoryName: state.categories.find((c) => c.id === i.categoryId)?.name ?? '', isAvailable: isItemAvailable(state, i.id), concurrencyToken: i.concurrencyToken,
    }));
}

function recordPayment(r: DemoRequest) {
  const { state, body } = r;
  const session = find(state.sessions, r.params[1], 'Oturum');
  const before = computeBill(state, session.id);
  const bill = billOf(state, session.id);
  if (r.idempotencyKey && bill.usedKeys.includes(r.idempotencyKey)) return before;
  if (session.status === 'Closed') throw new DemoHttpError(409, 'Hesap kapanmış.', 'BILL_FINALIZED');
  if (session.status !== 'BillRequested') throw new DemoHttpError(409, 'Önce hesap istenmeli.', 'BILL_NOT_REQUESTED');
  const amount: number = body.amountMinorUnits;
  const tip: number = body.tipMinorUnits ?? 0;
  const items: { orderItemId: string; quantity: number }[] = body.items ?? [];
  if (!(amount > 0) || tip < 0 || tip > amount) throw new DemoHttpError(400, 'Ödeme veya bahşiş tutarı geçersiz.');
  if (amount > before.balanceMinorUnits) throw new DemoHttpError(409, 'Ödeme borcu aşıyor.', 'BILL_BALANCE_EXCEEDED');
  if (items.length > 0) {
    const expected = items.reduce((sum, i) => {
      const units = before.lines.find((l) => l.orderItemId === i.orderItemId)?.remainingUnitAmounts ?? [];
      if (units.length < i.quantity) throw new DemoHttpError(409, 'Ürün zaten ödenmiş.', 'ITEMS_ALREADY_PAID');
      return sum + units.slice(0, i.quantity).reduce((a, b) => a + b, 0);
    }, 0);
    if (expected !== amount) throw new DemoHttpError(409, 'Seçilen ürünlerin tutarı değişti.', 'PAYMENT_AMOUNT_MISMATCH');
  }
  const tendered: number | null = body.method === 'Cash' ? body.cashTenderedMinorUnits ?? null : null;
  if (tendered !== null && tendered < amount + tip) throw new DemoHttpError(400, 'Verilen nakit yetersiz.');
  assertUnused(bill, r.idempotencyKey);
  bill.payments.push({
    id: newId(), method: body.method, amountMinorUnits: amount, tipMinorUnits: tip, tipDestination: tip > 0 ? body.tipDestination ?? 'Waiter' : null, refundedAmountMinorUnits: 0, refundedTipMinorUnits: 0,
    cashTenderedMinorUnits: tendered, changeMinorUnits: tendered === null ? 0 : tendered - amount - tip, reference: body.reference ?? null, createdAtUtc: nowIso(), items,
  });
  return announceBill(state, computeBill(state, session.id));
}

function refund(r: DemoRequest) {
  const sessionId = r.params[1]!;
  const bill = billOf(r.state, sessionId);
  const payment = find(bill.payments, r.params[2], 'Ödeme');
  requireApproval(r);
  const { amountMinorUnits: amount, tipMinorUnits: tip } = r.body;
  if (r.idempotencyKey && bill.usedKeys.includes(r.idempotencyKey)) return computeBill(r.state, sessionId);
  if (amount < 0 || tip < 0 || amount > payment.amountMinorUnits - payment.refundedAmountMinorUnits || tip > payment.tipMinorUnits - payment.refundedTipMinorUnits) {
    throw new DemoHttpError(409, 'İade ödemeyi aşıyor.', 'REFUND_EXCEEDS_PAYMENT');
  }
  assertUnused(bill, r.idempotencyKey);
  payment.refundedAmountMinorUnits += amount;
  payment.refundedTipMinorUnits += tip;
  return announceBill(r.state, computeBill(r.state, sessionId));
}

/** Hata atılırsa durum kaydedilmez; burada geri alma gerekmez. */
function discount(r: DemoRequest) {
  const sessionId = r.params[1]!;
  requireApproval(r);
  billOf(r.state, sessionId).discount = r.body.type === 'None' ? null : { type: r.body.type, value: r.body.value ?? 0, reason: r.body.reason ?? '' };
  const next = computeBill(r.state, sessionId);
  if (next.paidMinorUnits > next.totalMinorUnits) throw new DemoHttpError(409, 'İndirim hesabı alınmış ödemenin altına düşürür.', 'BILL_OVERPAID');
  return announceBill(r.state, next);
}

const closings = ({ state, params }: DemoRequest) => state.dayClosings.filter((c) => c.branchId === params[0]).sort((a, b) => b.sequenceNumber - a.sequenceNumber);

function closeDay(r: DemoRequest) {
  const { state, body } = r;
  const branchId = r.params[0]!;
  const last = closings(r)[0];
  const report = dayReport(state, branchId, last?.closedAtUtc ?? null);
  if (report.closedBillCount + report.voidedBillCount === 0) throw new DemoHttpError(409, 'Raporlanacak işlem yok.', 'DAY_HAS_NO_ACTIVITY');
  const work: { staffUserId: string; minutesWorked: number }[] = body.tipPoolWork ?? [];
  const shares = allocate(report.tipPoolMinorUnits, work.map((w) => w.minutesWorked));
  const { openingFloatMinorUnits, countedCashMinorUnits: countedMinorUnits } = body;
  const expectedMinorUnits = openingFloatMinorUnits + (report.payments.find((p) => p.method === 'Cash')?.netMinorUnits ?? 0);
  const closing = {
    id: newId(), branchId, sequenceNumber: (last?.sequenceNumber ?? 0) + 1, periodStartUtc: last?.closedAtUtc ?? null, closedAtUtc: nowIso(), closedByUserId: r.identity.userId ?? '',
    report: {
      ...report, tipPoolShares: work.map((w, i) => ({ ...w, amountMinorUnits: shares[i]! })),
      cash: { openingFloatMinorUnits, expectedMinorUnits, countedMinorUnits, differenceMinorUnits: countedMinorUnits - expectedMinorUnits },
    },
  };
  state.dayClosings.push(closing);
  return closing;
}

/** Demoda gerçek yazıcı yoktur; her fiş basılmış görünür. */
const printed = (kind: PrintJobKind, title: string): PrintJobDto => ({
  id: newId(), kind, title, status: 'Succeeded', printerName: 'Demo yazıcısı', attemptCount: 1, needsAttention: false, isReprint: kind === 'StationTicket', createdAtUtc: nowIso(), completedAtUtc: nowIso(),
});

function savePrinter(r: DemoRequest) {
  const existing = r.params[1] ? find(r.state.printers, r.params[1], 'Yazıcı') : null;
  if (existing) touch(existing, r);
  const { name, host, port, columns, codePage, stationIds, printsUnassigned, printsBills, backupPrinterId, isActive } = r.body;
  const values = { name, host, port, columns, codePage, stationIds, printsUnassigned, printsBills, backupPrinterId, isActive };
  if (existing) return Object.assign(existing, values);
  const printer = { ...values, id: newId(), branchId: r.params[0]!, concurrencyToken: newId() };
  r.state.printers.push(printer);
  return printer;
}

/** Anahtar formu demoda açılmaz: kimse gerçek iyzico anahtarını buraya yazmasın. */
const paymentAccount = () => ({ isAvailable: false, isLive: false, isConfigured: false });

export const operationsRoutes = [
  route('GET', `${K}/tickets`, ({ state, params, query }) => {
    const queue = query.get('queue');
    const isCompleted = query.get('view') === 'Completed';
    const statuses = isCompleted ? ['Ready', 'Completed'] : ['Queued', 'Acknowledged'];
    const all = state.tickets.filter((t) => t.branchId === params[0] && t.queue === queue && statuses.includes(t.status));
    if (isCompleted) all.reverse();
    return { queue, serverTimeUtc: nowIso(), totalCount: all.length, tickets: all.slice(0, 100).map((t) => ticketDto(state, t)) };
  }),
  ...(['acknowledge', 'ready', 'recall'] as const).map((action) => route('POST', `${K}/tickets/*/${action}`, ticketAction(action))),
  route('GET', `${K}/stock-items`, stockItems),

  route('GET', `${S}/bill`, ({ state, params }) => computeBill(state, params[1]!)),
  route('POST', `${S}/bill/payments`, recordPayment),
  route('POST', `${S}/bill/payments/*/refunds`, refund),
  route('POST', `${S}/bill/discount`, discount),
  route('GET', `${D}/preview`, (r) => {
    const branchId = r.params[0]!;
    const since = closings(r)[0]?.closedAtUtc ?? null;
    return { periodStartUtc: since, openSessionCount: r.state.sessions.filter((s) => s.branchId === branchId && isOpenSession(s)).length, report: dayReport(r.state, branchId, since) };
  }),
  route('GET', D, (r) => closings(r).slice(0, Number(r.query.get('limit') ?? 10))),
  route('POST', D, closeDay),

  route('GET', `${P}/status`, () => ({ isConfigured: true, isBridgeOnline: true, problemJobCount: 0, waitingJobCount: 0 })),
  route('GET', `${P}/jobs`, () => []),
  route('POST', `${P}/orders/*/reprint`, () => [printed('StationTicket', 'Mutfak fişi')]),
  route('POST', `${P}/sessions/*/bill`, () => [printed('Bill', 'Hesap')]),
  route('GET', `${P}/printers`, ({ state, params }) => state.printers.filter((p) => p.branchId === params[0])),
  route('POST', `${P}/printers`, savePrinter),
  route('PUT', `${P}/printers/*`, savePrinter),
  route('POST', `${P}/printers/*/test`, () => printed('Test', 'Deneme fişi')),
  route('GET', `${P}/bridges`, ({ state, params }) => state.bridges.filter((b) => b.branchId === params[0])),
  route('POST', `${P}/bridges`, ({ state, params, body }) => {
    const bridge = { id: newId(), branchId: params[0]!, name: body.name, isOnline: false, lastSeenAtUtc: null, createdAtUtc: nowIso() };
    state.bridges.push(bridge);
    return { bridge, token: 'demo-surumunde-calismaz' };
  }),
  route('POST', `${P}/bridges/*/revoke`, ({ state, params }) => {
    state.bridges = state.bridges.filter((b) => b.id !== params[1]);
    return undefined;
  }),

  route('GET', '/payments/account', paymentAccount),
  route('GET', '/payments/branches/*/online', ({ state, params }) =>
    state.sessions.filter((s) => s.branchId === params[0]).flatMap((s) => {
      const bill = state.bills.find((b) => b.sessionId === s.id);
      return (bill?.payments ?? []).filter((p) => p.method === 'Online').map((p) => ({
        id: p.id, tableNumber: find(state.tables, s.tableId).tableNumber, status: 'Succeeded', amountMinorUnits: p.amountMinorUnits, tipMinorUnits: p.tipMinorUnits, commissionMinorUnits: 0, currency: 'TRY',
        providerPaymentId: 'DEMO', failureCode: null, needsAttention: false, createdAtUtc: p.createdAtUtc, completedAtUtc: p.createdAtUtc,
      }));
    })),
];
