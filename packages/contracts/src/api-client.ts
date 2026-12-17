import { getCsrfToken } from './csrf';
import { canRefreshFor, refreshStaffSession } from './session-refresh';

export { getCsrfToken };

/**
 * Clears client-accessible authentication and CSRF cookies on logout.
 */
export function clearClientCookies(): void {
  if (typeof document === 'undefined') return;
  document.cookie = 'restaurant_csrf_token=; Path=/; Expires=Thu, 01 Jan 1970 00:00:00 GMT; SameSite=Strict';
}

const MUTATION_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export interface FetchWithCsrfOptions extends RequestInit {
  csrfToken?: string | null;
}

/**
 * Unified, secure API fetch client enforcing:
 * 1. Default `credentials: 'same-origin'` (ensuring HttpOnly auth cookies are reliably transmitted)
 * 2. Automatic attachment of `X-CSRF-Token` header for mutation requests (POST/PUT/PATCH/DELETE)
 * 3. Default JSON Content-Type and Accept headers
 */
export async function fetchWithCsrf(
  input: RequestInfo | URL,
  init?: FetchWithCsrfOptions
): Promise<Response> {
  const method = (init?.method || 'GET').toUpperCase();
  const headers = new Headers(init?.headers || {});

  if (!headers.has('Accept')) {
    headers.set('Accept', 'application/json');
  }

  if (MUTATION_METHODS.has(method)) {
    const token = init?.csrfToken !== undefined ? init.csrfToken : getCsrfToken();
    if (token && !headers.has('X-CSRF-Token')) {
      headers.set('X-CSRF-Token', token);
    }
  }

  if (init?.body && typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const finalInit: RequestInit = {
    ...init,
    method,
    headers,
    credentials: init?.credentials ?? 'same-origin',
  };

  const url = typeof input === 'string' ? input : input instanceof URL ? input.pathname : input.url;
  const startedAt = Date.now();
  const response = await fetch(input, finalInit);
  if (response.status !== 401 || !canRefreshFor(url) || finalInit.signal?.aborted) return response;

  // 401 alan istek sunucuda hiç işlenmemiştir; aynı gövdeyle güvenle yinelenir. CSRF anahtarı yenilemede değişir.
  if (!(await refreshStaffSession(startedAt))) return response;
  const renewed = getCsrfToken();
  if (MUTATION_METHODS.has(method) && renewed && init?.csrfToken === undefined) headers.set('X-CSRF-Token', renewed);
  return fetch(input, finalInit);
}
