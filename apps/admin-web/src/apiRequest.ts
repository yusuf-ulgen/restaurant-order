import { fetchWithCsrf } from '@restaurant-order/contracts';

export class ApiRequestError extends Error {
  constructor(public readonly status: number) {
    super(`HTTP ${status}`);
    this.name = 'ApiRequestError';
  }
}

/** JSON isteği gönderir. Sunucu ayrıntıları İngilizce olduğundan ekranlar yalnızca durum koduna göre mesaj seçer. */
export async function apiRequest<T>(url: string, init: { method?: string; body?: unknown; headers?: Record<string, string>; signal?: AbortSignal } = {}): Promise<T> {
  const res = await fetchWithCsrf(url, {
    method: init.method,
    headers: init.headers,
    signal: init.signal,
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
  if (!res.ok) throw new ApiRequestError(res.status);
  return (res.status === 204 ? undefined : await res.json()) as T;
}
