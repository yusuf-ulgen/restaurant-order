import { useCallback, useEffect, useState } from 'react';
import { fetchWithCsrf, SingleFlightRefreshQueue } from '@restaurant-order/contracts';

const refreshQueue = new SingleFlightRefreshQueue();

/** Oturum yenilenemediğinde uygulamayı giriş ekranına döndüren olay. */
export const SESSION_ENDED = 'platform-session-ended';

export class ApiError extends Error {
  constructor(public readonly status: number) {
    super(`HTTP ${status}`);
    this.name = 'ApiError';
  }
}

interface RequestOptions { method?: string; body?: unknown; ifMatch?: string; signal?: AbortSignal }

/** JSON isteği gönderir; erişim süresi dolduysa oturumu bir kez yeniler. */
export async function api<T>(url: string, { method, body, ifMatch, signal }: RequestOptions = {}): Promise<T> {
  const send = () => fetchWithCsrf(`/api/v1${url}`, {
    method, signal, headers: ifMatch ? { 'If-Match': `"${ifMatch}"` } : undefined, body: body === undefined ? undefined : JSON.stringify(body),
  });
  let res = await send();
  if (res.status === 401 && url !== '/auth/login') {
    const refreshed = await refreshQueue.executeRefresh(async () => (await fetchWithCsrf('/api/v1/auth/refresh', { method: 'POST' })).ok);
    if (refreshed) res = await send();
    if (res.status === 401) window.dispatchEvent(new Event(SESSION_ENDED));
  }
  if (!res.ok) throw new ApiError(res.status);
  return (res.status === 204 ? undefined : await res.json().catch(() => undefined)) as T;
}

const MESSAGES: Record<number, string> = {
  400: 'Girilen bilgiler kabul edilmedi. Alanları kontrol edin.',
  401: 'Oturumunuz sona erdi. Yeniden giriş yapın.',
  403: 'Bu işlem için platform yöneticisi oturumu gerekir.',
  404: 'Kayıt bulunamadı. Listeyi yenileyin.',
  409: 'Kayıt bu sırada değişti. Liste yenilendi, tekrar deneyin.',
};

/** Sunucu ayrıntıları İngilizce olduğundan mesaj durum koduna göre seçilir. */
export function errorText(error: unknown, overrides: Record<number, string> = {}): string {
  const status = error instanceof ApiError ? error.status : 0;
  return overrides[status] ?? MESSAGES[status] ?? 'Sunucuya ulaşılamadı. Biraz sonra tekrar deneyin.';
}

/** Adresi okur; adres değişince önceki yanıtı yok sayar. `refreshMs` verilirse ekran açık kaldıkça yenilenir. */
export function useRemote<T>(url: string, refreshMs?: number) {
  const [state, setState] = useState<{ url: string; data?: T; error?: unknown }>({ url });
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const load = () => api<T>(url, { signal: controller.signal }).then(
      (data) => { if (!controller.signal.aborted) setState({ url, data }); },
      (error: unknown) => { if (!controller.signal.aborted) setState((s) => ({ url, data: s.url === url ? s.data : undefined, error })); }
    );
    void load();
    const timer = refreshMs ? setInterval(() => void load(), refreshMs) : undefined;
    return () => {
      controller.abort();
      clearInterval(timer);
    };
  }, [url, refreshMs, revision]);

  const reload = useCallback(() => setRevision((r) => r + 1), []);
  const current: typeof state = state.url === url ? state : { url };
  return { data: current.data, error: current.error, reload };
}
