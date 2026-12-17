import type { CustomerSessionDto, DiningSessionDto, OnlinePaymentDto, RestaurantTableDto, ServiceRequestDto, StaffServiceRequestDto } from '@restaurant-order/contracts';
import { announceBill, assertUnused, billOf, computeBill, isFlagOn } from '../billing';
import { bump, DemoHttpError, DemoRequest, find, omit, route } from '../http';
import { emit, isOpenSession, openSession, placeOrder } from '../orders';
import { DemoPayment, DemoState, newId, nowIso } from '../state';

const HOUR = 3_600_000;

/** Kalıcı kod masanın kendisidir; anahtarı yenilenmiş masada kodun sonuna sürüm eklenir. Hesaba özel kod oturumu taşır. */
export const tableToken = (t: RestaurantTableDto): string => (t.qrVersion > 1 ? `${t.publicCode}.v${t.qrVersion}` : t.publicCode);
export const sessionToken = (s: DiningSessionDto): string => `oturum-${s.id}`;

function resolve(state: DemoState, token: string): { table: RestaurantTableDto; session?: DiningSessionDto; mode: 'static' | 'dynamic' } {
  if (token.startsWith('oturum-')) {
    const session = state.sessions.find((s) => sessionToken(s) === token);
    if (!session || !isOpenSession(session)) throw new DemoHttpError(410, 'Bu oturum kapanmış. Masadaki QR kodu okutun.', undefined, 'Session Closed');
    return { table: find(state.tables, session.tableId), session, mode: 'dynamic' };
  }
  const table = state.tables.find((t) => t.publicCode === token.replace(/\.v\d+$/, ''));
  if (!table) throw new DemoHttpError(400, 'Geçersiz QR kod.');
  if (tableToken(table) !== token) throw new DemoHttpError(410, 'Bu QR kod yenilenmiş. Masadaki yeni kodu okutun.', undefined, 'QR Revoked');
  if (!table.isActive) throw new DemoHttpError(400, 'Masa kullanım dışı.', undefined, 'Table Inactive');
  return { table, session: state.sessions.find((s) => s.tableId === table.id && isOpenSession(s)), mode: 'static' };
}

/** Birleştirilen masanın müşterisi yeni oturumda devam eder. */
function currentSession({ state, identity }: DemoRequest): DiningSessionDto {
  let session = state.sessions.find((s) => s.id === identity.diningSessionId);
  while (session?.mergedIntoSessionId) {
    const next: string = session.mergedIntoSessionId;
    session = state.sessions.find((s) => s.id === next);
  }
  if (!session) throw new DemoHttpError(401, 'Oturum yok.');
  if (!isOpenSession(session)) throw new DemoHttpError(401, 'Masa oturumu kapandı.', undefined, 'Session Expired');
  return session;
}

function sessionDto(state: DemoState, s: DiningSessionDto): CustomerSessionDto {
  const table = find(state.tables, s.tableId);
  return {
    sessionId: s.id, tenantId: s.tenantId, branchId: s.branchId, tableId: s.tableId, tableNumber: table.tableNumber, tableName: table.name,
    sessionStatus: s.status, concurrencyToken: s.concurrencyToken, guestCount: s.guestCount, openedAtUtc: s.openedAtUtc,
  };
}

const requestDto = (r: StaffServiceRequestDto): ServiceRequestDto => ({ ...omit(r, 'tableNumber'), idempotencyKey: r.id });

export function announceRequest(state: DemoState, r: StaffServiceRequestDto): void {
  emit(state, r.branchId, 'table.service_request_status_changed', r.id, {
    service_request_id: r.id, table_id: r.tableId, dining_session_id: r.diningSessionId, new_status: r.status, updated_at_utc: nowIso(),
  });
}

/** Gerçek sistemde ödeme iyzico sayfasında alınır. Demoda kart istenmez; ödeme hemen başarılı sayılır. */
function payOnline(request: DemoRequest): OnlinePaymentDto {
  const { state, body, idempotencyKey, orderOrigin } = request;
  const session = currentSession(request);
  const bill = billOf(state, session.id);
  const { balanceMinorUnits, currency } = computeBill(state, session.id);
  if (!isFlagOn(state, session.branchId, 'OnlinePayments')) throw new DemoHttpError(409, 'Çevrim içi ödeme kapalı.', 'ONLINE_PAYMENT_UNAVAILABLE');
  if (session.status !== 'BillRequested') throw new DemoHttpError(409, 'Önce hesap isteyin.', 'BILL_NOT_REQUESTED');
  if (!assertUnused(bill, idempotencyKey)) return bill.online.at(-1)!;
  if (body.amountMinorUnits > balanceMinorUnits) throw new DemoHttpError(409, 'Tutar kalan borcu aşıyor.', 'BILL_BALANCE_EXCEEDED');
  const id = newId();
  const tip = body.tipMinorUnits ?? 0;
  const payment: DemoPayment = {
    id, method: 'Online', amountMinorUnits: body.amountMinorUnits, tipMinorUnits: tip, tipDestination: tip > 0 ? 'Waiter' : null,
    refundedAmountMinorUnits: 0, refundedTipMinorUnits: 0, changeMinorUnits: 0, reference: 'DEMO', createdAtUtc: nowIso(), items: [],
  };
  bill.payments.push(payment);
  const online: OnlinePaymentDto = {
    id, status: 'Succeeded', amountMinorUnits: body.amountMinorUnits, tipMinorUnits: tip, currency,
    pageUrl: `${orderOrigin}/?payment=${id}`, expiresAtUtc: new Date(Date.now() + HOUR).toISOString(),
  };
  bill.online.push(online);
  announceBill(state, computeBill(state, session.id));
  return online;
}

export const customerRoutes = [
  route('GET', '/qr/resolve', ({ state, query }) => {
    const { table, session, mode } = resolve(state, query.get('token') ?? '');
    return {
      tenantId: table.tenantId, branchId: table.branchId, brandName: state.theme.displayName, branchName: find(state.branches, table.branchId).name,
      tableNumber: table.tableNumber, tableName: table.name, mode, hasActiveSession: Boolean(session), activeSessionStatus: session?.status ?? null,
    };
  }),
  route('POST', '/qr/exchange', ({ state, body, identity }) => {
    const { table, session: existing } = resolve(state, body.token ?? '');
    const session = existing ?? openSession(state, table, 1, null);
    identity.diningSessionId = session.id;
    return {
      sessionId: session.id, sessionStatus: session.status, accessTokenExpiresAt: new Date(Date.now() + 4 * HOUR).toISOString(),
      tenantId: table.tenantId, branchId: table.branchId, tableNumber: table.tableNumber, tableName: table.name,
    };
  }),
  route('GET', '/customer/session', (r) => sessionDto(r.state, currentSession(r))),
  route('GET', '/customer/orders', (r) => {
    const session = currentSession(r);
    return r.state.orders.filter((o) => o.diningSessionId === session.id).reverse();
  }),
  route('GET', '/customer/orders/*', (r) => {
    const session = currentSession(r);
    return find(r.state.orders.filter((o) => o.diningSessionId === session.id), r.params[0], 'Sipariş');
  }),
  route('POST', '/customer/orders', (r) =>
    placeOrder(r.state, currentSession(r), r.body.items, 'Customer', r.idempotencyKey ?? newId(), {
      fingerprint: r.body.clientPricingPolicyFingerprint, total: r.body.clientExpectedTotalMinorUnits,
    })),
  route('GET', '/customer/service-requests/open', (r) => {
    const session = currentSession(r);
    return r.state.requests.filter((x) => x.diningSessionId === session.id && (x.status === 'Open' || x.status === 'Acknowledged')).map(requestDto);
  }),
  route('POST', '/customer/service-requests', (r) => {
    const { state, body } = r;
    const session = currentSession(r);
    const open = state.requests.find((x) => x.diningSessionId === session.id && x.requestType === body.requestType && x.status === 'Open');
    if (open) return requestDto(open);
    const created: StaffServiceRequestDto = {
      id: newId(), tenantId: session.tenantId, branchId: session.branchId, diningSessionId: session.id, tableId: session.tableId,
      tableNumber: find(state.tables, session.tableId).tableNumber, requestType: body.requestType, status: 'Open', note: body.note ?? null, createdAtUtc: nowIso(), concurrencyToken: newId(),
    };
    state.requests.push(created);
    emit(state, session.branchId, 'table.service_requested', created.id, {
      service_request_id: created.id, table_id: session.tableId, dining_session_id: session.id, request_type: String(body.requestType).toUpperCase(), requested_at_utc: created.createdAtUtc,
    });
    return requestDto(created);
  }),
  route('DELETE', '/customer/service-requests/*', (r) => {
    const session = currentSession(r);
    const found = find(r.state.requests.filter((x) => x.diningSessionId === session.id), r.params[0], 'Talep');
    if (found.status === 'Open') {
      found.status = 'Cancelled';
      bump(found);
      announceRequest(r.state, found);
    }
    return requestDto(found);
  }),
  route('GET', '/customer/bill', (r) => computeBill(r.state, currentSession(r).id)),
  route('GET', '/customer/bill/online-payments', (r) => {
    const session = currentSession(r);
    const bill = computeBill(r.state, session.id);
    const isEnabled = isFlagOn(r.state, session.branchId, 'OnlinePayments');
    return {
      isEnabled, canPayNow: isEnabled && session.status === 'BillRequested', tipsEnabled: bill.tipsEnabled, splitEnabled: bill.splitEnabled, availableMinorUnits: bill.balanceMinorUnits, pending: [],
    };
  }),
  route('POST', '/customer/bill/online-payments', payOnline),
  route('GET', '/customer/bill/online-payments/*', (r) => find(billOf(r.state, currentSession(r).id).online, r.params[0], 'Ödeme')),
];
