import {
  fetchWithCsrf,
  PreparationStationContract,
  PrintBridgeDto,
  PrinterDto,
  PrintJobDto,
  RegisteredPrintBridgeDto,
  SavePrinterRequest,
} from '@restaurant-order/contracts';

export class PrintingApiError extends Error {
  constructor(public readonly status: number) {
    super(`HTTP ${status}`);
    this.name = 'PrintingApiError';
  }
}

async function send<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetchWithCsrf(url, init);
  if (!res.ok) throw new PrintingApiError(res.status);
  return (res.status === 204 ? undefined : await res.json()) as T;
}

const base = (branchId: string) => `/api/v1/printing/branches/${branchId}`;
const body = (value: unknown) => JSON.stringify(value);

export const printingApi = {
  printers: (branchId: string) => send<PrinterDto[]>(`${base(branchId)}/printers`),
  bridges: (branchId: string) => send<PrintBridgeDto[]>(`${base(branchId)}/bridges`),
  stations: (branchId: string) => send<PreparationStationContract[]>(`/api/v1/restaurant-config/branches/${branchId}/stations`),
  save: (branchId: string, request: SavePrinterRequest, existing?: PrinterDto) =>
    existing
      ? send<PrinterDto>(`${base(branchId)}/printers/${existing.id}`, { method: 'PUT', headers: { 'If-Match': `"${existing.concurrencyToken}"` }, body: body(request) })
      : send<PrinterDto>(`${base(branchId)}/printers`, { method: 'POST', body: body(request) }),
  test: (branchId: string, printerId: string) =>
    send<PrintJobDto>(`${base(branchId)}/printers/${printerId}/test`, { method: 'POST', headers: { 'Idempotency-Key': crypto.randomUUID() } }),
  addBridge: (branchId: string, name: string) => send<RegisteredPrintBridgeDto>(`${base(branchId)}/bridges`, { method: 'POST', body: body({ name }) }),
  revokeBridge: (branchId: string, bridgeId: string) => send<void>(`${base(branchId)}/bridges/${bridgeId}/revoke`, { method: 'POST' }),
};
