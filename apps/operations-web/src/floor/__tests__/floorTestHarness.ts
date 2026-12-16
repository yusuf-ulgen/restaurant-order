import { vi } from 'vitest';
import type {
  DiningSessionDto,
  StaffOrderResponseDto,
  StaffServiceRequestDto,
  TableFloorStatusDto,
} from '@restaurant-order/contracts';

export interface RecordedCall {
  method: string;
  url: string;
  body: unknown;
  headers: Record<string, string>;
}

export type RouteHandler = (call: RecordedCall) => Response | Promise<Response> | undefined;

export const json = (data: unknown, status = 200): Response =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });

export const problem = (status: number, detail: string): Response => json({ status, detail }, status);

/**
 * `fetch` çağrılarını kaydeden ve rota işleyicisine yönlendiren sahte ağ katmanı.
 * İşleyici `undefined` dönerse boş bir 200 yanıtı üretilir.
 */
export function installFetchMock(handler: RouteHandler): RecordedCall[] {
  const calls: RecordedCall[] = [];
  vi.spyOn(global, 'fetch').mockImplementation(async (input, init) => {
    const url =
      typeof input === 'string' ? input : input instanceof URL ? input.toString() : (input as Request).url;
    const headers: Record<string, string> = {};
    new Headers(init?.headers || {}).forEach((value, key) => {
      headers[key.toLowerCase()] = value;
    });

    let body: unknown;
    if (typeof init?.body === 'string') {
      try {
        body = JSON.parse(init.body);
      } catch {
        body = init.body;
      }
    }

    const call: RecordedCall = { method: (init?.method || 'GET').toUpperCase(), url, body, headers };
    calls.push(call);
    return (await handler(call)) ?? json({});
  });
  return calls;
}

export const findCall = (calls: RecordedCall[], method: string, urlPart: string): RecordedCall | undefined =>
  calls.find((c) => c.method === method && c.url.includes(urlPart));

export function makeSession(overrides: Partial<DiningSessionDto> = {}): DiningSessionDto {
  return {
    id: 'sess-1',
    tenantId: 'tenant-1',
    branchId: 'branch-1',
    tableId: 'table-1',
    status: 'Active',
    guestCount: 2,
    openedAtUtc: new Date(Date.now() - 12 * 60000).toISOString(),
    concurrencyToken: 'sess-token-1',
    createdAtUtc: new Date(Date.now() - 12 * 60000).toISOString(),
    ...overrides,
  } as DiningSessionDto;
}

export function makeTable(overrides: {
  id?: string;
  tableNumber?: string;
  name?: string;
  isActive?: boolean;
  derivedStatus?: string;
  activeSession?: DiningSessionDto | null;
  readyItemsCount?: number;
  activeOrdersCount?: number;
} = {}): TableFloorStatusDto {
  const id = overrides.id ?? 'table-1';
  return {
    table: {
      id,
      branchId: 'branch-1',
      diningAreaId: 'area-1',
      tableNumber: overrides.tableNumber ?? 'B-1',
      name: overrides.name ?? 'Bahçe Masa 1',
      capacity: 4,
      isActive: overrides.isActive ?? true,
    },
    derivedStatus: overrides.derivedStatus,
    activeSession: overrides.activeSession ?? null,
    readyItemsCount: overrides.readyItemsCount,
    activeOrdersCount: overrides.activeOrdersCount,
  } as unknown as TableFloorStatusDto;
}

export function makeServiceRequest(overrides: Partial<StaffServiceRequestDto> = {}): StaffServiceRequestDto {
  return {
    id: 'sr-1',
    tenantId: 'tenant-1',
    branchId: 'branch-1',
    diningSessionId: 'sess-1',
    tableId: 'table-1',
    tableNumber: 'B-1',
    requestType: 'Waiter',
    note: 'Peçete lütfen',
    status: 'Open',
    concurrencyToken: 'sr-token-1',
    createdAtUtc: new Date().toISOString(),
    ...overrides,
  } as StaffServiceRequestDto;
}

export function makeOrder(overrides: Partial<StaffOrderResponseDto> = {}): StaffOrderResponseDto {
  return {
    id: 'order-1',
    tenantId: 'tenant-1',
    branchId: 'branch-1',
    diningSessionId: 'sess-1',
    tableId: 'table-1',
    roundNumber: 1,
    orderSource: 'Staff',
    status: 'Submitted',
    currency: 'TRY',
    subtotalMinorUnits: 25000,
    taxMinorUnits: 2500,
    serviceChargeMinorUnits: 1250,
    totalMinorUnits: 28750,
    idempotencyKey: 'idem-1',
    concurrencyToken: 'order-token-1',
    createdAtUtc: new Date().toISOString(),
    items: [
      {
        id: 'item-1',
        menuItemId: 'menu-1',
        itemName: 'Adana Kebap',
        variantName: 'Bir Buçuk',
        quantity: 1,
        unitPriceMinorUnits: 25000,
        modifierTotalMinorUnits: 0,
        lineTotalMinorUnits: 25000,
        taxRateBasisPoints: 1000,
        status: 'Submitted',
        createdAtUtc: new Date().toISOString(),
        modifiers: [],
      },
      {
        id: 'item-2',
        menuItemId: 'menu-2',
        itemName: 'Ayran',
        quantity: 2,
        unitPriceMinorUnits: 3000,
        modifierTotalMinorUnits: 0,
        lineTotalMinorUnits: 6000,
        taxRateBasisPoints: 1000,
        status: 'Cancelled',
        createdAtUtc: new Date().toISOString(),
        modifiers: [],
      },
    ],
    ...overrides,
  } as unknown as StaffOrderResponseDto;
}
