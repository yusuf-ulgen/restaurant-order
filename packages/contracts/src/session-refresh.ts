import { SingleFlightRefreshQueue } from './auth';
import { getCsrfToken } from './csrf';

const queue = new SingleFlightRefreshQueue();
const REFRESHED_AT_KEY = 'ro_session_refreshed_at';
let isEnabled = false;

/**
 * Personel uygulamalarında açılışta bir kez çağrılır. Erişim belirteci 10 dakikalıktır; süresi dolunca istek, oturum
 * yenilenip bir kez yinelenir. Müşteri uygulamasında yenileme belirteci yoktur, bu yüzden orada açılmaz.
 */
export function enableSessionRefresh(enabled = true): void {
  isEnabled = enabled;
}

/** Giriş ve cihaz uçlarının 401 yanıtı süre dolması değildir; yenileme denenmez. */
export function canRefreshFor(url: string): boolean {
  if (!isEnabled) return false;
  const path = url.replace(/^https?:\/\/[^/]+/, '');
  return path === '/api/v1/auth/me' || !/^\/api\/v1\/(auth|terminals)(\/|$)/.test(path);
}

function lastRefreshAt(): number {
  try {
    return Number(localStorage.getItem(REFRESHED_AT_KEY)) || 0;
  } catch {
    return 0;
  }
}

/**
 * Oturumu yeniler. Yenileme belirteci tek kullanımlıktır ve ikinci kullanımı sunucu hırsızlık sayıp oturumu kapatır;
 * bu yüzden aynı anda dolan iki sekme sıraya girer ve ikincisi, birincinin yenilediği oturumla devam eder.
 *
 * @param failedSince 401 alan isteğin başladığı an; bundan sonra yapılmış bir yenileme yeterlidir.
 */
export function refreshStaffSession(failedSince: number = Date.now()): Promise<boolean> {
  if (!isEnabled) return Promise.resolve(false);
  return queue.executeRefresh(async () => {
    const refresh = async () => {
      if (lastRefreshAt() > failedSince) return true;
      try {
        const token = getCsrfToken();
        const response = await fetch('/api/v1/auth/refresh', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { Accept: 'application/json', ...(token ? { 'X-CSRF-Token': token } : {}) },
        });
        if (response.ok) {
          try {
            localStorage.setItem(REFRESHED_AT_KEY, String(Date.now()));
          } catch {
            // Depolama kapalıysa yalnızca sekmeler arası paylaşım kaybolur.
          }
        }
        return response.ok;
      } catch {
        return false;
      }
    };
    const locks = typeof navigator === 'undefined' ? undefined : navigator.locks;
    return locks ? locks.request('ro-session-refresh', refresh) : refresh();
  });
}
