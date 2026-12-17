import {
  fetchWithCsrf,
  ApplyDiscountRequest,
  BillDto,
  CloseDayRequest,
  DayClosingDto,
  DayClosingPreviewDto,
  DiningSessionDto,
  RecordPaymentRequest,
  RefundPaymentRequest,
} from '@restaurant-order/contracts';
import { ApiError, handleResponse } from '../floor/api';

const session = (branchId: string, sessionId: string) => `/api/v1/floor/branches/${branchId}/sessions/${sessionId}`;
const days = (branchId: string) => `/api/v1/billing/branches/${branchId}/day-closings`;

const post = (body: unknown, headers: Record<string, string> = {}): RequestInit => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/json', ...headers },
  body: JSON.stringify(body),
});

const ERROR_MESSAGES: Record<string, string> = {
  BILL_BALANCE_EXCEEDED: 'Ödeme kalan borcu aşıyor. Hesap yenilendi, lütfen kontrol edin.',
  BILL_OVERPAID: 'Bu değişiklik hesabı alınmış ödemenin altına düşürür. Önce aradaki farkı iade edin.',
  BILL_FINALIZED: 'Hesap kapanmış; artık değiştirilemez.',
  BILL_UNPAID_BALANCE: 'Masada ödenmemiş borç var; oturum kapatılamaz.',
  SESSION_HAS_UNSERVED_ITEMS: 'Servis edilmemiş ürün var. Teslim edin veya iptal edin, sonra masayı kapatın.',
  BILL_NOT_REQUESTED: 'Önce hesap istenmelidir.',
  PAYMENT_AMOUNT_MISMATCH: 'Seçilen ürünlerin tutarı değişti. Hesap yenilendi, lütfen yeniden seçin.',
  ITEMS_ALREADY_PAID: 'Seçilen ürünlerden bazıları zaten ödenmiş.',
  REFUND_EXCEEDS_PAYMENT: 'İade, ödemenin kalan tutarını aşıyor.',
  BILLING_FEATURE_DISABLED: 'Bu özellik şubede kapalı.',
  DAY_HAS_NO_ACTIVITY: 'Son kapanıştan bu yana raporlanacak işlem yok.',
  BILL_MIXED_CURRENCY: 'Farklı para birimleri birlikte raporlanamaz.',
  ONLINE_PAYMENT_UNAVAILABLE: 'iyzico hesabı bağlı değil; iade gönderilemedi.',
  PAYMENT_PROVIDER_REJECTED: 'iyzico iadeyi kabul etmedi. Para hareketi olmadı; tutarı kontrol edip yeniden deneyin.',
  PAYMENT_PROVIDER_UNCERTAIN: 'İade iyzico’ya gönderildi ama yanıt gelmedi. Otomatik kontrol ediliyor; tekrar iade yapmayın.',
};

/** Sunucu ayrıntıları İngilizce olduğundan bilinen kodları personelin anlayacağı metne çevirir. */
export function billingErrorMessage(error: unknown, fallback: string): string {
  if (!(error instanceof ApiError)) return 'Sunucuya ulaşılamadı. İşlemi aynı bilgilerle yeniden deneyebilirsiniz.';
  if (error.errorCode && ERROR_MESSAGES[error.errorCode]) return ERROR_MESSAGES[error.errorCode] as string;
  if (error.status === 403) return 'Bu işlem için yetkiniz yok veya yönetici onayı geçersiz.';
  return fallback;
}

export const fetchBill = async (branchId: string, sessionId: string, signal?: AbortSignal): Promise<BillDto> =>
  handleResponse(await fetchWithCsrf(`${session(branchId, sessionId)}/bill`, { signal }));

export const recordPayment = async (
  branchId: string, sessionId: string, request: RecordPaymentRequest, idempotencyKey: string
): Promise<BillDto> =>
  handleResponse(await fetchWithCsrf(`${session(branchId, sessionId)}/bill/payments`, post(request, { 'Idempotency-Key': idempotencyKey })));

export const refundPayment = async (
  branchId: string, sessionId: string, paymentId: string, request: RefundPaymentRequest, idempotencyKey: string
): Promise<BillDto> =>
  handleResponse(await fetchWithCsrf(
    `${session(branchId, sessionId)}/bill/payments/${paymentId}/refunds`, post(request, { 'Idempotency-Key': idempotencyKey })));

export const applyDiscount = async (branchId: string, sessionId: string, request: ApplyDiscountRequest): Promise<BillDto> =>
  handleResponse(await fetchWithCsrf(`${session(branchId, sessionId)}/bill/discount`, post(request)));

export const claimSession = async (branchId: string, sessionId: string): Promise<DiningSessionDto> =>
  handleResponse(await fetchWithCsrf(`${session(branchId, sessionId)}/claim`, post({})));

export const closeSession = async (branchId: string, sessionId: string, concurrencyToken: string): Promise<DiningSessionDto> =>
  handleResponse(await fetchWithCsrf(`${session(branchId, sessionId)}/close`, post({ concurrencyToken }, { 'If-Match': `"${concurrencyToken}"` })));

export const fetchDayPreview = async (branchId: string, signal?: AbortSignal): Promise<DayClosingPreviewDto> =>
  handleResponse(await fetchWithCsrf(`${days(branchId)}/preview`, { signal }));

export const fetchDayClosings = async (branchId: string, signal?: AbortSignal): Promise<DayClosingDto[]> =>
  handleResponse(await fetchWithCsrf(`${days(branchId)}?limit=10`, { signal }));

export const closeDay = async (branchId: string, request: CloseDayRequest, idempotencyKey: string): Promise<DayClosingDto> =>
  handleResponse(await fetchWithCsrf(days(branchId), post(request, { 'Idempotency-Key': idempotencyKey })));

export interface StaffMember {
  userId: string;
  email: string;
  role: string;
  displayName?: string | null;
}

export const fetchBranchStaff = async (branchId: string, signal?: AbortSignal): Promise<StaffMember[]> =>
  handleResponse(await fetchWithCsrf(`/api/v1/staff?branchId=${branchId}`, { signal }));
