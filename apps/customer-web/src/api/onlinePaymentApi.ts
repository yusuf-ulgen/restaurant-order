import { fetchWithCsrf, type OnlinePaymentDto, type OnlinePaymentOptionsDto, type StartOnlinePaymentRequest } from '@restaurant-order/contracts';

const BASE = '/api/v1/customer/bill/online-payments';

export class OnlinePaymentError extends Error {
  constructor(public readonly status: number, public readonly code?: string) {
    super(`HTTP ${status}`);
    this.name = 'OnlinePaymentError';
  }
}

async function send<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetchWithCsrf(BASE + path, { credentials: 'include', ...init }).catch(() => {
    throw new OnlinePaymentError(0);
  });
  if (!res.ok) {
    const problem = (await res.json().catch(() => ({}))) as { errorCode?: string; code?: string };
    throw new OnlinePaymentError(res.status, problem.errorCode ?? problem.code);
  }
  return (await res.json()) as T;
}

export const onlinePaymentApi = {
  options: () => send<OnlinePaymentOptionsDto>(''),
  get: (id: string) => send<OnlinePaymentDto>(`/${id}`),
  start: (request: StartOnlinePaymentRequest, idempotencyKey: string) =>
    send<OnlinePaymentDto>('', { method: 'POST', headers: { 'Idempotency-Key': idempotencyKey }, body: JSON.stringify(request) }),
  abandon: (id: string) => send<OnlinePaymentDto>(`/${id}/abandon`, { method: 'POST', body: '{}' }),
};

const MESSAGES: Record<string, string> = {
  ONLINE_PAYMENT_IN_PROGRESS: 'Bu masa için başka bir telefondan ödeme sürüyor. Bitmesini bekleyin veya daha düşük tutar seçin.',
  ONLINE_PAYMENT_TOO_MANY_ATTEMPTS: 'Çok fazla deneme yapıldı. Lütfen görevli personele ödeyin.',
  ONLINE_PAYMENT_UNAVAILABLE: 'Ödeme sayfası açılamadı. Kartınızdan para çekilmedi. Tekrar deneyin veya personele ödeyin.',
  BILL_BALANCE_EXCEEDED: 'Kalan tutar değişti. Güncel tutarı kontrol edin.',
  BILL_NOT_REQUESTED: 'Ödemeden önce hesap istenmelidir.',
};

export function onlinePaymentMessage(error: unknown): string {
  if (!(error instanceof OnlinePaymentError) || error.status === 0) return 'Bağlantı kurulamadı. Tekrar deneyin.';
  if (error.code && MESSAGES[error.code]) return MESSAGES[error.code]!;
  return error.status === 400 ? 'Bilgilerinizi kontrol edin.' : 'Ödeme başlatılamadı. Tekrar deneyin veya personele ödeyin.';
}

/** Ödeme kuruluşunun sayfasına geçiş; testte değiştirilebilir. */
export const paymentNavigation = { open: (url: string) => window.location.assign(url) };

/** Ödeme sayfasından dönüşte adresteki kimliği okur ve adres çubuğundan siler. */
export function takeReturnedPaymentId(): string | null {
  const params = new URLSearchParams(window.location.search);
  const id = params.get('payment');
  if (!id) return null;
  params.delete('payment');
  const query = params.toString();
  window.history.replaceState(null, '', `${window.location.pathname}${query ? `?${query}` : ''}${window.location.hash}`);
  return /^[0-9a-f-]{36}$/i.test(id) ? id : null;
}
