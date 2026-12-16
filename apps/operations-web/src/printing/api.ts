import { fetchWithCsrf, PrintingStatusDto, PrintJobDto } from '@restaurant-order/contracts';
import { ApiError, handleResponse } from '../floor/api';

const base = (branchId: string) => `/api/v1/printing/branches/${branchId}`;
const post = (key?: string): RequestInit => ({ method: 'POST', headers: key ? { 'Idempotency-Key': key } : {} });

export const fetchPrintingStatus = async (branchId: string, signal?: AbortSignal): Promise<PrintingStatusDto> =>
  handleResponse(await fetchWithCsrf(`${base(branchId)}/status`, { signal }));

export const fetchProblemJobs = async (branchId: string, signal?: AbortSignal): Promise<PrintJobDto[]> =>
  handleResponse(await fetchWithCsrf(`${base(branchId)}/jobs?problemsOnly=true`, { signal }));

export const reprintJob = async (branchId: string, jobId: string, key: string): Promise<PrintJobDto> =>
  handleResponse(await fetchWithCsrf(`${base(branchId)}/jobs/${jobId}/reprint`, post(key)));

export const resolveJob = async (branchId: string, jobId: string): Promise<PrintJobDto> =>
  handleResponse(await fetchWithCsrf(`${base(branchId)}/jobs/${jobId}/resolve`, post()));

export const reprintOrder = async (branchId: string, orderId: string, key: string): Promise<PrintJobDto[]> =>
  handleResponse(await fetchWithCsrf(`${base(branchId)}/orders/${orderId}/reprint`, post(key)));

export const printBill = async (branchId: string, sessionId: string, key: string): Promise<PrintJobDto[]> =>
  handleResponse(await fetchWithCsrf(`${base(branchId)}/sessions/${sessionId}/bill`, post(key)));

export const fetchServableItemIds = async (branchId: string, sessionId: string, signal?: AbortSignal): Promise<string[]> =>
  handleResponse(await fetchWithCsrf(`/api/v1/floor/branches/${branchId}/sessions/${sessionId}/orders/servable-items`, { signal }));

const JOB_ERRORS: Record<string, string> = {
  PAPER_OUT: 'Yazıcıda kâğıt bitti.',
  COVER_OPEN: 'Yazıcının kapağı açık.',
  PRINTER_UNREACHABLE: 'Yazıcıya ulaşılamıyor; kapalı veya ağa bağlı değil.',
  CONNECTION_LOST: 'Baskı sırasında bağlantı koptu.',
  BRIDGE_TIMEOUT: 'Yazdırma köprüsü sonucu bildirmedi.',
  EXPIRED: 'Fiş 30 dakika içinde basılamadı.',
};

export const jobErrorText = (job: PrintJobDto): string => (job.lastError && JOB_ERRORS[job.lastError]) || 'Fiş basılamadı.';

export function printRequestError(error: unknown): string {
  if (error instanceof ApiError && error.status === 400) return 'Bu fiş için tanımlı etkin yazıcı yok. Yöneticiniz yazıcı ayarlarını kontrol etmeli.';
  if (error instanceof ApiError && error.status === 403) return 'Yazdırma yetkiniz yok.';
  return 'Yazdırma isteği gönderilemedi. Yeniden deneyin.';
}
