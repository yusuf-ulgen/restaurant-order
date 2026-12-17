import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { enableSessionRefresh, fetchWithCsrf, refreshStaffSession } from '@restaurant-order/contracts';

const reply = (status: number) => new Response('{}', { status });

/** Erişim belirteci 10 dakikalıktır; personel bunu fark etmemelidir. */
describe('session refresh', () => {
  const calls: { url: string; init: RequestInit }[] = [];
  let expired = true;
  let refreshStatus = 200;

  beforeEach(() => {
    calls.length = 0;
    expired = true;
    refreshStatus = 200;
    localStorage.clear();
    document.cookie = 'restaurant_csrf_token=eski; Path=/';
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
      calls.push({ url, init: { ...init, headers: new Headers(init.headers) } });
      if (url === '/api/v1/auth/refresh') {
        if (refreshStatus === 200) {
          expired = false;
          document.cookie = 'restaurant_csrf_token=yeni; Path=/';
        }
        return reply(refreshStatus);
      }
      return reply(expired ? 401 : 200);
    }));
    enableSessionRefresh();
  });

  afterEach(() => {
    enableSessionRefresh(false);
    vi.unstubAllGlobals();
  });

  const urls = () => calls.map((c) => c.url);

  it('renews once and repeats the same request with the new CSRF token', async () => {
    const res = await fetchWithCsrf('/api/v1/staff/invite', { method: 'POST', body: '{"a":1}' });
    expect(res.status).toBe(200);
    expect(urls()).toEqual(['/api/v1/staff/invite', '/api/v1/auth/refresh', '/api/v1/staff/invite']);
    expect(calls[2]!.init.body).toBe('{"a":1}');
    expect((calls[2]!.init.headers as Headers).get('X-CSRF-Token')).toBe('yeni');
  });

  it('shares one renewal between requests that expire together', async () => {
    const results = await Promise.all(['/api/v1/a', '/api/v1/b', '/api/v1/c'].map((url) => fetchWithCsrf(url)));
    expect(results.map((r) => r.status)).toEqual([200, 200, 200]);
    expect(urls().filter((url) => url === '/api/v1/auth/refresh')).toHaveLength(1);
  });

  it('uses the renewal of another tab instead of spending the token twice', async () => {
    localStorage.setItem('ro_session_refreshed_at', String(Date.now() + 1000));
    expect(await refreshStaffSession(Date.now())).toBe(true);
    expect(calls).toHaveLength(0);
  });

  it('returns the 401 when the session cannot be renewed', async () => {
    refreshStatus = 401;
    expect((await fetchWithCsrf('/api/v1/staff')).status).toBe(401);
    expect(urls()).toEqual(['/api/v1/staff', '/api/v1/auth/refresh']);
  });

  it('never renews for a wrong password, a wrong PIN or an unenrolled device, nor when it is off', async () => {
    for (const url of ['/api/v1/auth/login', '/api/v1/auth/pin/login', '/api/v1/terminals/current']) await fetchWithCsrf(url, { method: 'POST' });
    enableSessionRefresh(false);
    await fetchWithCsrf('/api/v1/customer/orders');
    expect(urls()).not.toContain('/api/v1/auth/refresh');
  });
});
