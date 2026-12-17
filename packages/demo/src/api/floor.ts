import type { DiningSessionDto, RestaurantTableDto, TableFloorStatusDto } from '@restaurant-order/contracts';
import { archiveBill, computeBill } from '../billing';
import { bump, DemoHttpError, DemoRequest, find, raw, route, touch } from '../http';
import { emit, isOpenSession, openSession, placeOrder, setItemStatus } from '../orders';
import { qrSvg } from '../qr';
import { DemoState, newId, nowIso } from '../state';
import { announceRequest, sessionToken, tableToken } from './customer';
import { requireApproval } from './staff';

const F = '/floor/branches/*';
const HOUR = 3_600_000;
const tablesOf = ({ state, params }: DemoRequest): RestaurantTableDto[] => state.tables.filter((t) => t.branchId === params[0]);
const tableAt = (r: DemoRequest): RestaurantTableDto => find(tablesOf(r), r.params[1], 'Masa');
const sessionAt = (r: DemoRequest): DiningSessionDto => find(r.state.sessions.filter((s) => s.branchId === r.params[0]), r.params[1], 'Oturum');
const isActiveRequest = (status: string) => status === 'Open' || status === 'Acknowledged';
const openSessionOn = (state: DemoState, tableId: string) => state.sessions.find((s) => s.tableId === tableId && isOpenSession(s));

function tableStatus(state: DemoState, table: RestaurantTableDto): TableFloorStatusDto {
  const session = openSessionOn(state, table.id) ?? null;
  const orders = session ? state.orders.filter((o) => o.diningSessionId === session.id) : [];
  const ready = orders.flatMap((o) => o.items).filter((i) => i.status === 'Ready').length;
  const active = orders.filter((o) => o.items.some((i) => i.status === 'Submitted' || i.status === 'InPreparation')).length;
  const status = !table.isActive ? 'Inactive' : !session ? 'Available' : session.status === 'BillRequested' ? 'BillRequested' : ready > 0 ? 'ReadyToServe' : active > 0 ? 'OrderPending' : 'Seated';
  return {
    table, activeSession: session, activeServiceRequestsCount: session ? state.requests.filter((r) => r.diningSessionId === session.id && isActiveRequest(r.status)).length : 0,
    readyItemsCount: ready, activeOrdersCount: active, derivedStatus: status,
  };
}

const LAYOUT = ['positionX', 'positionY', 'width', 'height', 'rotationDegrees', 'shape'] as const;
const applyLayout = (table: RestaurantTableDto, source: Partial<RestaurantTableDto>): RestaurantTableDto =>
  Object.assign(table, Object.fromEntries(LAYOUT.map((k) => [k, source[k] ?? table[k]])));

function setTableActive(isActive: boolean) {
  return (r: DemoRequest) => {
    const table = tableAt(r);
    if (!isActive && openSessionOn(r.state, table.id)) throw new DemoHttpError(409, 'Açık oturumu olan masa kapatılamaz.');
    touch(table, r);
    table.isActive = isActive;
    return table;
  };
}

function createTable(r: DemoRequest): RestaurantTableDto {
  const { state, body, params } = r;
  if (tablesOf(r).some((t) => t.tableNumber === body.tableNumber)) throw new DemoHttpError(409, 'Bu masa numarası kullanılıyor.');
  const branch = find(state.branches, params[0], 'Şube');
  const id = newId();
  const table: RestaurantTableDto = {
    positionX: 100, positionY: 100, width: 100, height: 100, rotationDegrees: 0, shape: 'Square', ...body, id, tenantId: state.tenantId, branchId: branch.id,
    isActive: true, qrVersion: 1, publicCode: `demo-${branch.slug}-${id.slice(0, 8)}`, concurrencyToken: newId(), createdAtUtc: nowIso(),
  };
  state.tables.push(table);
  return table;
}

function moveRecords(state: DemoState, fromSession: string, toSession: string, table: RestaurantTableDto): void {
  for (const order of state.orders.filter((o) => o.diningSessionId === fromSession)) {
    Object.assign(order, { diningSessionId: toSession, tableId: table.id });
    for (const ticket of state.tickets.filter((t) => t.orderId === order.id)) ticket.tableId = table.id;
  }
  for (const request of state.requests.filter((x) => x.diningSessionId === fromSession)) {
    Object.assign(request, { diningSessionId: toSession, tableId: table.id, tableNumber: table.tableNumber });
  }
}

function closeSession(r: DemoRequest): DiningSessionDto {
  const { state } = r;
  const session = sessionAt(r);
  const bill = computeBill(state, session.id);
  if (bill.unservedItemCount > 0) throw new DemoHttpError(409, 'Servis edilmemiş ürün var.', 'SESSION_HAS_UNSERVED_ITEMS');
  if (bill.balanceMinorUnits > 0) throw new DemoHttpError(409, 'Ödenmemiş borç var.', 'BILL_UNPAID_BALANCE');
  touch(session, r);
  Object.assign(session, { status: 'Closed', closedAtUtc: nowIso() });
  archiveBill(state, session.id);
  for (const request of state.requests.filter((x) => x.diningSessionId === session.id && isActiveRequest(x.status))) request.status = 'Completed';
  emit(state, session.branchId, 'table.session_closed', session.id, { dining_session_id: session.id, table_id: session.tableId, closed_at_utc: session.closedAtUtc });
  return session;
}

function transfer(r: DemoRequest): DiningSessionDto {
  const { state, body } = r;
  const session = sessionAt(r);
  const target = find(tablesOf(r), body.targetTableId, 'Masa');
  if (!target.isActive || openSessionOn(state, target.id)) throw new DemoHttpError(409, 'Hedef masa dolu veya kapalı.');
  touch(session, r);
  const from = session.tableId;
  session.tableId = target.id;
  moveRecords(state, session.id, session.id, target);
  emit(state, session.branchId, 'table.session_transferred', session.id, { dining_session_id: session.id, source_table_id: from, target_table_id: target.id });
  return session;
}

function merge(r: DemoRequest): DiningSessionDto {
  const { state, body } = r;
  const source = sessionAt(r);
  const target = find(state.sessions, body.targetSessionId, 'Oturum');
  if (source.id === target.id || source.status !== 'Active' || target.status !== 'Active') throw new DemoHttpError(409, 'Yalnızca iki aktif masa birleştirilebilir.');
  if (computeBill(state, source.id).paidMinorUnits > 0) throw new DemoHttpError(409, 'Ödeme alınmış masa birleştirilemez.');
  touch(source, r);
  const offset = state.orders.filter((o) => o.diningSessionId === target.id).length;
  for (const order of state.orders.filter((o) => o.diningSessionId === source.id)) order.roundNumber += offset;
  moveRecords(state, source.id, target.id, find(state.tables, target.tableId));
  Object.assign(source, { status: 'Closed', closedAtUtc: nowIso(), closeReason: 'Merged', mergedIntoSessionId: target.id });
  target.guestCount += source.guestCount;
  bump(target);
  emit(state, source.branchId, 'table.session_merged', source.id, {
    source_session_id: source.id, target_session_id: target.id, source_table_id: source.tableId, target_table_id: target.tableId,
  });
  return target;
}

function requestBill(r: DemoRequest): DiningSessionDto {
  const session = sessionAt(r);
  if (session.status === 'BillRequested') return session;
  touch(session, r);
  Object.assign(session, { status: 'BillRequested', billRequestedAtUtc: nowIso() });
  emit(r.state, session.branchId, 'table.service_requested', session.id, {
    service_request_id: session.id, table_id: session.tableId, dining_session_id: session.id, request_type: 'BILL', requested_at_utc: session.billRequestedAtUtc,
  });
  return session;
}

function setRequestStatus(status: 'Acknowledged' | 'Completed') {
  return (r: DemoRequest) => {
    const request = find(r.state.requests, r.params[1], 'Talep');
    touch(request, r);
    Object.assign(request, status === 'Acknowledged' ? { status, acknowledgedAtUtc: nowIso() } : { status, completedAtUtc: nowIso() });
    announceRequest(r.state, request);
    return request;
  };
}

const ordersOf = (r: DemoRequest) => r.state.orders.filter((o) => o.diningSessionId === r.params[1]);

function itemAt(r: DemoRequest) {
  const order = find(ordersOf(r), r.params[2], 'Sipariş');
  return { order, item: find(order.items, r.params[3], 'Ürün') };
}

const page = <T>(list: T[], query: URLSearchParams): T[] => {
  const offset = Number(query.get('offset') ?? 0);
  return list.slice(offset, offset + Number(query.get('limit') ?? 100));
};

const readyItems = (r: DemoRequest) =>
  r.state.orders.filter((o) => o.branchId === r.params[0]).flatMap((o) =>
    o.items.filter((i) => i.status === 'Ready').map((i) => ({
      orderId: o.id, itemId: i.id, diningSessionId: o.diningSessionId, tableId: o.tableId, tableNumber: find(r.state.tables, o.tableId).tableNumber, roundNumber: o.roundNumber,
      itemName: i.itemName, variantName: i.variantName, quantity: i.quantity, status: i.status, createdAtUtc: i.createdAtUtc, updatedAtUtc: i.updatedAtUtc,
    })));

export const floorRoutes = [
  route('GET', `${F}/status`, (r) => ({ branchId: r.params[0], tables: tablesOf(r).map((t) => tableStatus(r.state, t)) })),
  route('GET', `${F}/tables`, (r) => {
    const [area, active] = [r.query.get('diningAreaId'), r.query.get('isActive')];
    return tablesOf(r).filter((t) => (!area || t.diningAreaId === area) && (!active || String(t.isActive) === active));
  }),
  route('POST', `${F}/tables`, createTable),
  route('PUT', `${F}/tables/batch-layout`, (r) =>
    r.body.items.map((item: Partial<RestaurantTableDto> & { tableId: string }) => {
      const table = find(tablesOf(r), item.tableId, 'Masa');
      touch(table, { ...r, ifMatch: null, body: item });
      return applyLayout(table, item);
    })),
  route('GET', `${F}/tables/*`, tableAt),
  route('PUT', `${F}/tables/*`, (r) => {
    const table = tableAt(r);
    const { diningAreaId, tableNumber, name, capacity } = r.body;
    if (tablesOf(r).some((t) => t.id !== table.id && t.tableNumber === tableNumber)) throw new DemoHttpError(409, 'Bu masa numarası kullanılıyor.');
    touch(table, r);
    return Object.assign(table, { diningAreaId, tableNumber, name, capacity });
  }),
  route('PUT', `${F}/tables/*/layout`, (r) => {
    const table = tableAt(r);
    touch(table, r);
    return applyLayout(table, r.body);
  }),
  route('POST', `${F}/tables/*/activate`, setTableActive(true)),
  route('POST', `${F}/tables/*/deactivate`, setTableActive(false)),
  route('GET', `${F}/tables/*/qr`, (r) => {
    const table = tableAt(r);
    const token = tableToken(table);
    const svg = qrSvg(`${r.orderOrigin}/q/${token}`);
    if (r.query.get('format') === 'svg') return raw('image/svg+xml', svg);
    return { tableId: table.id, publicCode: table.publicCode, qrVersion: table.qrVersion, mode: 'static', token, svg };
  }),
  route('GET', `${F}/tables/*/qr/metadata`, (r) => {
    const { id: tableId, tableNumber, name, publicCode, qrVersion, isActive } = tableAt(r);
    return { tableId, tableNumber, name, publicCode, qrVersion, isActive, keyId: 'demo' };
  }),
  route('POST', `${F}/tables/*/qr/rotate`, (r) => {
    const table = tableAt(r);
    touch(table, r);
    table.qrVersion += 1;
    return table;
  }),

  route('POST', `${F}/tables/*/sessions`, (r) => openSession(r.state, tableAt(r), r.body.guestCount, r.identity.role === 'Waiter' ? r.identity.userId ?? null : null)),
  route('GET', `${F}/sessions/*`, sessionAt),
  route('POST', `${F}/sessions/*/qr`, (r) => {
    const session = sessionAt(r);
    const token = sessionToken(session);
    return {
      sessionId: session.id, tableId: session.tableId, publicCode: find(r.state.tables, session.tableId).publicCode, mode: 'dynamic', token,
      svg: qrSvg(`${r.orderOrigin}/q/${token}`), expiresAt: new Date(Date.now() + HOUR).toISOString(),
    };
  }),
  route('POST', `${F}/sessions/*/activate`, (r) => {
    const session = sessionAt(r);
    touch(session, r);
    session.status = 'Active';
    return session;
  }),
  route('POST', `${F}/sessions/*/request-bill`, requestBill),
  route('POST', `${F}/sessions/*/claim`, (r) => {
    const session = sessionAt(r);
    session.assignedWaiterId = r.identity.userId ?? null;
    bump(session);
    return session;
  }),
  route('POST', `${F}/sessions/*/close`, closeSession),
  route('POST', `${F}/sessions/*/transfer`, transfer),
  route('POST', `${F}/sessions/*/merge`, merge),

  route('GET', `${F}/sessions/*/orders`, (r) => ordersOf(r).sort((a, b) => b.roundNumber - a.roundNumber)),
  route('POST', `${F}/sessions/*/orders`, (r) =>
    placeOrder(r.state, sessionAt(r), r.body.items, 'Staff', r.idempotencyKey ?? newId(), {
      fingerprint: r.body.clientPricingPolicyFingerprint, total: r.body.clientExpectedTotalMinorUnits,
    })),
  route('GET', `${F}/sessions/*/orders/servable-items`, (r) => ordersOf(r).flatMap((o) => o.items).filter((i) => i.status === 'Ready').map((i) => i.id)),
  route('POST', `${F}/sessions/*/orders/*/items/*/cancel`, (r) => {
    const { order, item } = itemAt(r);
    if (item.status === 'Cancelled' || item.status === 'Served') throw new DemoHttpError(409, 'Bu ürün artık iptal edilemez.');
    if (item.status !== 'Submitted') requireApproval(r);
    touch(order, r);
    setItemStatus(r.state, order, item, 'Cancelled');
    return order;
  }),
  route('POST', `${F}/sessions/*/orders/*/items/*/serve`, (r) => {
    const { order, item } = itemAt(r);
    if (item.status !== 'Ready') throw new DemoHttpError(409, 'Ürün hazır değil.');
    setItemStatus(r.state, order, item, 'Served');
    return order;
  }),
  route('GET', `${F}/orders/ready-items`, (r) => page(readyItems(r), r.query)),
  route('GET', `${F}/service-requests`, (r) => {
    const [table, session, status] = [r.query.get('tableId'), r.query.get('sessionId'), r.query.get('status')];
    const found = r.state.requests.filter((x) =>
      x.branchId === r.params[0] && (!table || x.tableId === table) && (!session || x.diningSessionId === session) && (status !== 'active' || isActiveRequest(x.status)));
    return page(found, r.query);
  }),
  route('POST', `${F}/service-requests/*/acknowledge`, setRequestStatus('Acknowledged')),
  route('POST', `${F}/service-requests/*/complete`, setRequestStatus('Completed')),
];
