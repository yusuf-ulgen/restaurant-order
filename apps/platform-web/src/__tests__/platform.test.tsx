import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import * as contracts from '@restaurant-order/contracts';
import type { AuditEventDto, PlatformHealthDto, PlatformTenantDto, SubscriptionPlanDto } from '@restaurant-order/contracts';
import { App } from '../App';
import { describeDetails } from '../audit/AuditView';
import { currentMonth, elapsed, hundredths, isEmail, isSlug, parseHundredths, percent, toSlug } from '../format';
import { overallState, queueState } from '../health/HealthView';

interface Call { method: string; url: string; body: unknown; headers: Headers }
type Responder = (call: Call) => Response | undefined;

const ok = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const fail = (status: number) => new Response(JSON.stringify({ detail: 'english detail' }), { status });

const plan: SubscriptionPlanDto = { id: 'p-1', name: 'Standart', monthlyFeeMinorUnits: 150_000, currency: 'TRY', commissionBasisPoints: 250, fixedFeeMinorUnits: 100, isActive: true, concurrencyToken: 'pt-1', activeTenants: 2 };
const closedPlan: SubscriptionPlanDto = { ...plan, id: 'p-2', name: 'Eski', isActive: false, fixedFeeMinorUnits: 0, activeTenants: 0 };
const tenant: PlatformTenantDto = { id: 't-1', name: 'Kadıköy Lokantası', slug: 'kadikoy', status: 'Active', createdAtUtc: '2026-12-01T10:00:00Z', concurrencyToken: 'tt-1', activeBranches: 2, openTables: 3, planId: null, planName: null };
const suspended: PlatformTenantDto = { ...tenant, id: 't-2', name: 'Moda Kafe', slug: 'moda', status: 'Suspended', openTables: 0, planId: 'p-1', planName: 'Standart' };
const closed: PlatformTenantDto = { ...tenant, id: 't-3', name: 'Kapanan Yer', slug: 'kapanan', status: 'Closed' };
const tenantPage = { items: [tenant, suspended, closed], totalCount: 3, page: 1, pageSize: 25 };
const minutes = Array.from({ length: 60 }, (_, i) => ({ minuteUtc: new Date(Date.UTC(2026, 11, 17, 9, i)).toISOString(), requests: 2, serverErrors: i === 5 ? 3 : 0 }));
const health: PlatformHealthDto = {
  checkedAtUtc: '2026-12-17T10:00:00Z', databaseMilliseconds: 12, isRedisHealthy: true, redisMilliseconds: 2,
  queues: [
    { queue: 'Events', pending: 4, oldestPendingAtUtc: '2026-12-17T09:48:00Z', failed: 0 }, { queue: 'Push', pending: 1, oldestPendingAtUtc: '2026-12-17T09:59:30Z', failed: 0 },
    { queue: 'Identity', pending: 0, oldestPendingAtUtc: null, failed: 2 }, { queue: 'Printing', pending: 0, oldestPendingAtUtc: null, failed: 0 },
  ],
  instance: { slot: 'blue', startedAtUtc: '2026-12-17T08:00:00Z', staffConnections: 5, customerConnections: 7, minutes },
};

function mockApi(respond: Responder = () => undefined): Call[] {
  const calls: Call[] = [];
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const call = { method: init?.method ?? 'GET', url: String(input).replace('/api/v1', ''), body: init?.body ? JSON.parse(String(init.body)) : undefined, headers: new Headers(init?.headers) };
    calls.push(call);
    const custom = respond(call);
    if (custom) return custom;
    if (call.url === '/auth/me') return ok({ role: 'SuperAdmin' });
    if (call.url.startsWith('/platform/tenants')) return ok(tenantPage);
    if (call.url === '/platform/plans') return ok([plan, closedPlan]);
    if (call.url.startsWith('/platform/revenue')) return ok({ month: '2026-12', monthlyPlanFees: [{ currency: 'TRY', amountMinorUnits: 300_000 }], volumes: [{ tenantId: 't-1', tenantName: tenant.name, currency: 'TRY', billCount: 4, volumeMinorUnits: 123_450 }], commissions: [{ tenantId: 't-1', tenantName: 'Komisyonlu Yer', currency: 'TRY', paymentCount: 2, volumeMinorUnits: 20_000, commissionMinorUnits: 520 }] });
    if (call.url.startsWith('/platform/audit')) return ok({ items: [], hasMore: false });
    return call.url === '/platform/health' ? ok(health) : ok({});
  });
  return calls;
}

const openView = async (name: string) => fireEvent.click((await screen.findAllByRole('button', { name }))[0]!);
const change = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

describe('Platform Web', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    contracts.enableSessionRefresh();
  });
  afterEach(cleanup);

  describe('session', () => {
    it('signs in without a restaurant code and signs out', async () => {
      let isSignedIn = false;
      const calls = mockApi((c) => {
        if (c.url === '/auth/me') return isSignedIn ? undefined : fail(401);
        if (c.url === '/auth/refresh') return fail(401);
        if (c.url !== '/auth/login') return undefined;
        isSignedIn = true;
        return ok({ user: { role: 'SuperAdmin', email: 'platform@example.test' } });
      });
      render(<App />);
      fireEvent.change(await screen.findByLabelText(/E-posta/), { target: { value: ' platform@example.test ' } });
      change(/Parola/, 'synthetic-password');
      fireEvent.click(screen.getByRole('button', { name: 'Giriş yap' }));
      expect(await screen.findByText('platform@example.test')).toBeDefined();
      expect(calls.find((c) => c.url === '/auth/login')?.body).toEqual({ email: 'platform@example.test', password: 'synthetic-password' });
      fireEvent.click(screen.getByRole('button', { name: 'Çıkış yap' }));
      expect(await screen.findByRole('button', { name: 'Giriş yap' })).toBeDefined();
      expect(calls.some((c) => c.url === '/auth/logout' && c.method === 'POST')).toBe(true);
    });

    it.each([[401, 'E-posta veya parola hatalı.'], [429, 'Çok fazla deneme'], [500, 'Sunucuya ulaşılamadı']])('explains sign-in error %i', async (status, message) => {
      mockApi((c) => (c.url === '/auth/login' ? fail(status) : c.url.startsWith('/auth') ? fail(401) : undefined));
      render(<App />);
      fireEvent.change(await screen.findByLabelText(/E-posta/), { target: { value: 'platform@example.test' } });
      change(/Parola/, 'synthetic-password');
      fireEvent.click(screen.getByRole('button', { name: 'Giriş yap' }));
      expect((await screen.findByRole('alert')).textContent).toContain(message);
    });

    it('does not open with a restaurant session', async () => {
      mockApi((c) => (c.url === '/auth/me' ? ok({ role: 'RestaurantAdmin' }) : undefined));
      render(<App />);
      expect(await screen.findByRole('button', { name: 'Giriş yap' })).toBeDefined();
    });

    it('refreshes an expired session once and returns to sign-in when it ended', async () => {
      let isExpired = true;
      let canRefresh = true;
      const calls = mockApi((c) => {
        if (c.url === '/auth/refresh') {
          isExpired = !canRefresh;
          return canRefresh ? ok({}) : fail(401);
        }
        return c.url.startsWith('/platform') && isExpired ? fail(401) : undefined;
      });
      render(<App />);
      expect(await screen.findByText('3 işletme')).toBeDefined();
      expect(calls.filter((c) => c.url === '/auth/refresh')).toHaveLength(1);
      isExpired = true;
      canRefresh = false;
      await openView('Denetim günlüğü');
      expect(await screen.findByRole('button', { name: 'Giriş yap' })).toBeDefined();
    });
  });

  describe('tenants', () => {
    it('lists tenants and offers only valid actions', async () => {
      mockApi();
      render(<App />);
      const active = await screen.findByRole('row', { name: tenant.name });
      expect(Array.from(active.children, (cell) => cell.textContent)).toEqual(['Kadıköy Lokantasıkadikoy, 01.12.2026 açıldı', 'Etkin', 'Plan seçilmedi', '2', '3', expect.stringContaining('Askıya al')]);
      expect(within(active).getByRole('button', { name: 'Askıya al' })).toBeDefined();
      expect(within(screen.getByRole('row', { name: suspended.name })).getByRole('button', { name: 'Yeniden aç' })).toBeDefined();
      expect(within(screen.getByRole('row', { name: closed.name })).queryByRole('button')).toBeNull();
    });

    it('searches, filters and pages', async () => {
      const calls = mockApi((c) => (c.url.startsWith('/platform/tenants') ? ok({ ...tenantPage, totalCount: 60, page: Number(new URLSearchParams(c.url.split('?')[1]).get('page') ?? 1) }) : undefined));
      render(<App />);
      fireEvent.click(await screen.findByRole('button', { name: 'Sonraki' }));
      expect(await screen.findByText('2 / 3')).toBeDefined();
      fireEvent.click(screen.getByRole('button', { name: 'Önceki' }));
      expect(await screen.findByText('1 / 3')).toBeDefined();
      change('Ad veya kod', ' moda ');
      fireEvent.click(screen.getByRole('button', { name: 'Ara' }));
      change('Durum', 'Suspended');
      await waitFor(() => expect(calls.some((c) => c.url === '/platform/tenants?search=moda&status=Suspended&page=1')).toBe(true));
    });

    it('opens a tenant with a suggested code and reports a taken code', async () => {
      let attempt = 0;
      const calls = mockApi((c) => (c.method === 'POST' && c.url === '/platform/tenants' ? (++attempt === 1 ? fail(409) : ok(tenant, 201)) : undefined));
      render(<App />);
      await screen.findByText('3 işletme');
      fireEvent.click(screen.getByRole('button', { name: 'Yeni işletme' }));
      const submit = screen.getByRole('button', { name: 'İşletmeyi aç' });
      fireEvent.click(submit);
      expect(screen.getByText('İşletme adını yazın.')).toBeDefined();
      expect(screen.getByText('Geçerli bir e-posta adresi yazın.')).toBeDefined();
      change(/İlk şube/, '-');
      change(/İşletme adı/, 'Çiğdem Köftecisi');
      expect((screen.getByLabelText(/İşletme kodu/) as HTMLInputElement).value).toBe('cigdem-koftecisi');
      change(/Yönetici e-postası/, 'yonetici@example.test');
      fireEvent.click(submit);
      expect(screen.getByText(/Şube adı en az iki/)).toBeDefined();
      change(/İlk şube/, 'Beşiktaş');
      change('Plan', 'p-1');
      expect(screen.queryByRole('option', { name: 'Eski' })).toBeNull();
      fireEvent.click(submit);
      expect(await screen.findByText(/Bu işletme kodu kullanılıyor/)).toBeDefined();
      change(/İşletme kodu/, 'Cigdem');
      fireEvent.click(submit);
      expect(screen.getByText(/Küçük harf, rakam/)).toBeDefined();
      change(/İşletme kodu/, 'cigdem-2');
      await waitFor(() => expect((submit as HTMLButtonElement).disabled).toBe(false));
      fireEvent.click(submit);
      expect(await screen.findByText('Çiğdem Köftecisi açıldı. Yöneticiye davet gönderildi.')).toBeDefined();
      expect(calls.filter((c) => c.method === 'POST').at(-1)?.body).toEqual({
        name: 'Çiğdem Köftecisi', slug: 'cigdem-2', brandName: 'Çiğdem Köftecisi', branchName: 'Beşiktaş', branchSlug: 'besiktas', timezone: 'Europe/Istanbul',
        currency: 'TRY', adminEmail: 'yonetici@example.test', adminName: null, planId: 'p-1',
      });
    });

    it('asks for a reason, warns about open tables and sends the version', async () => {
      const calls = mockApi((c) => (c.method === 'PUT' && calls.filter((x) => x.method === 'PUT').length === 1 ? fail(409) : undefined));
      render(<App />);
      fireEvent.click(within(await screen.findByRole('row', { name: tenant.name })).getByRole('button', { name: 'Askıya al' }));
      const dialog = screen.getByRole('dialog');
      expect(dialog.textContent).toContain('3 açık masa var');
      const submit = within(dialog).getByRole('button', { name: 'İşletmeyi askıya al' });
      fireEvent.click(submit);
      expect(within(dialog).getByText('Gerekçe yazın.')).toBeDefined();
      change(/Gerekçe/, ' Ödeme gecikti ');
      fireEvent.click(submit);
      expect(await within(dialog).findByText(/Kayıt bu sırada değişti/)).toBeDefined();
      await waitFor(() => expect((submit as HTMLButtonElement).disabled).toBe(false));
      fireEvent.click(submit);
      expect(await screen.findByText(`${tenant.name} askıya alındı.`)).toBeDefined();
      const call = calls.filter((c) => c.method === 'PUT').at(-1)!;
      expect([call.url, call.body, call.headers.get('If-Match')]).toEqual(['/platform/tenants/t-1/status', { status: 'Suspended', reason: 'Ödeme gecikti' }, '"tt-1"']);
    });

    it('reactivates a tenant and changes a plan', async () => {
      const calls = mockApi();
      render(<App />);
      const open = async (name: string) => fireEvent.click(within(await screen.findByRole('row', { name: suspended.name })).getByRole('button', { name }));
      await open('Yeniden aç');
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'İşletmeyi yeniden aç' }));
      expect(await screen.findByText('Moda Kafe yeniden açıldı.')).toBeDefined();
      await open('Planı değiştir');
      fireEvent.change(within(screen.getByRole('dialog')).getByLabelText('Plan'), { target: { value: 'p-1' } });
      fireEvent.click(screen.getByRole('button', { name: 'Planı kaydet' }));
      expect(await screen.findByText('Moda Kafe planı kaydedildi.')).toBeDefined();
      expect(calls.filter((c) => c.method === 'PUT').map((c) => c.body)).toEqual([{ status: 'Active', reason: null }, { planId: 'p-1' }]);
    });

    it('invites an administrator and explains an already accepted invitation', async () => {
      const calls = mockApi((c) => (c.url.endsWith('/admin-invitation') ? (calls.filter((x) => x.method === 'POST').length === 1 ? fail(400) : new Response(null, { status: 204 })) : undefined));
      render(<App />);
      fireEvent.click(within(await screen.findByRole('row', { name: tenant.name })).getByRole('button', { name: 'Yönetici davet et' }));
      const submit = screen.getByRole('button', { name: 'Daveti gönder' });
      fireEvent.click(submit);
      expect(screen.getByText('Geçerli bir e-posta adresi yazın.')).toBeDefined();
      change(/E-posta/, ' ayse@example.test ');
      change('Ad', 'Ayşe');
      fireEvent.click(submit);
      expect(await screen.findByText(/daveti zaten kabul etmiş/)).toBeDefined();
      await waitFor(() => expect((submit as HTMLButtonElement).disabled).toBe(false));
      fireEvent.click(submit);
      expect(await screen.findByText('ayse@example.test adresine davet gönderildi.')).toBeDefined();
      expect(calls.filter((c) => c.method === 'POST').at(-1)).toMatchObject({ url: '/platform/tenants/t-1/admin-invitation', body: { email: 'ayse@example.test', name: 'Ayşe' } });
    });

    it('explains that a plan is needed first', async () => {
      mockApi((c) => (c.url === '/platform/plans' ? ok([closedPlan]) : undefined));
      render(<App />);
      fireEvent.click(within(await screen.findByRole('row', { name: tenant.name })).getByRole('button', { name: 'Planı değiştir' }));
      expect(screen.getByText(/Açık plan yok/)).toBeDefined();
    });

    it('offers a retry when the list cannot be loaded', async () => {
      let isBroken = true;
      mockApi((c) => (isBroken && c.url.startsWith('/platform/tenants') ? fail(403) : undefined));
      render(<App />);
      expect((await screen.findByRole('alert')).textContent).toContain('platform yöneticisi oturumu');
      isBroken = false;
      fireEvent.click(screen.getByRole('button', { name: 'Tekrar dene' }));
      expect(await screen.findByText('3 işletme')).toBeDefined();
    });
  });

  describe('plans', () => {
    it('shows fees, volume and the commission note for the chosen month', async () => {
      const calls = mockApi();
      render(<App />);
      await openView('Planlar ve gelir');
      expect((await screen.findByRole('row', { name: 'Standart' })).textContent).toMatch(/StandartYeni işletmelere açık.*1\.500,00%2,5.*1,002Düzenle/);
      expect(screen.getByRole('row', { name: 'Eski' }).textContent).toMatch(/^EskiKapalı.*%2,5Yok0Düzenle$/);
      expect((await screen.findByRole('row', { name: /Kadıköy/ })).textContent).toContain('1.234,50');
      expect(screen.getByRole('row', { name: /Komisyonlu Yer/ }).textContent).toContain('5,20');
      expect(screen.getByText(/komisyonu siz faturalarsınız/)).toBeDefined();
      expect(screen.getByText('Toplam 4 hesap')).toBeDefined();
      expect(screen.getByText('Toplam 2 çevrim içi ödeme')).toBeDefined();
      change('Ay', '2026-03');
      await waitFor(() => expect(calls.some((c) => c.url === '/platform/revenue?year=2026&month=3')).toBe(true));
    });

    it('validates and saves a new plan, then edits it with its version', async () => {
      const calls = mockApi((c) => (c.method === 'PUT' ? fail(409) : undefined));
      render(<App />);
      await openView('Planlar ve gelir');
      await screen.findByRole('row', { name: 'Standart' });
      fireEvent.click(screen.getByRole('button', { name: 'Yeni plan' }));
      const save = () => fireEvent.click(screen.getByRole('button', { name: 'Planı kaydet' }));
      change('Aylık ücret', '1.500,00');
      change(/komisyonu/, '101');
      change(/sabit ücret/, 'x');
      save();
      expect(screen.getByText('Plan adını yazın.')).toBeDefined();
      expect(screen.getAllByText(/1500 veya 1500,50/)).toHaveLength(2);
      expect(screen.getByText(/0 ile 100 arasında/)).toBeDefined();
      change(/Plan adı/, 'Pro');
      change('Aylık ücret', '2500,5');
      change(/komisyonu/, '1,75');
      change(/sabit ücret/, '0');
      change('Para birimi', 'EUR');
      fireEvent.click(screen.getByLabelText('Yeni işletmelere açık'));
      save();
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ name: 'Pro', monthlyFeeMinorUnits: 250_050, currency: 'EUR', commissionBasisPoints: 175, fixedFeeMinorUnits: 0, isActive: false });

      fireEvent.click(within(screen.getByRole('row', { name: 'Standart' })).getByRole('button', { name: 'Düzenle' }));
      expect((screen.getByLabelText('Aylık ücret') as HTMLInputElement).value).toBe('1500,00');
      save();
      expect(await screen.findByText(/Bu adda bir plan var/)).toBeDefined();
      expect(calls.find((c) => c.method === 'PUT')?.headers.get('If-Match')).toBe('"pt-1"');
    });

    it('explains the empty state', async () => {
      mockApi((c) => (c.url === '/platform/plans' ? ok([]) : c.url.startsWith('/platform/revenue') ? ok({ month: '2026-12', monthlyPlanFees: [], volumes: [], commissions: [] }) : undefined));
      render(<App />);
      await openView('Planlar ve gelir');
      expect(await screen.findByText(/Henüz plan yok/)).toBeDefined();
      expect(await screen.findByText('Bu ay kapanan hesap yok.')).toBeDefined();
    });
  });

  describe('audit', () => {
    const event = (id: string, patch: Partial<AuditEventDto> = {}): AuditEventDto => ({ id, source: 'Platform', eventType: 'tenant_suspended', createdAtUtc: `2026-12-17T10:00:0${id}Z`, tenantId: 't-1', tenantName: tenant.name, actorEmail: 'platform@example.test', ipAddress: '203.0.113.7', detailsJson: '{"reason":"Ödeme gecikti","x":null}', ...patch });

    it('filters, describes and pages the events', async () => {
      let isBroken = true;
      const calls = mockApi((c) => {
        if (c.url === '/platform/tenants?search=yok') return ok({ ...tenantPage, items: [], totalCount: 0 });
        if (!c.url.startsWith('/platform/audit')) return undefined;
        if (!c.url.includes('before=')) return ok({ items: [event('2')], hasMore: true });
        if (isBroken) return fail(500);
        return ok({ items: [event('1', { source: 'Tenant', eventType: 'custom_event', actorEmail: null, detailsJson: null })], hasMore: false });
      });
      render(<App />);
      await openView('Denetim günlüğü');
      const list = await screen.findByRole('table', { name: 'Denetim kayıtları' });
      expect(list.textContent).toContain('İşletme askıya alındı');
      expect(Array.from(within(list).getAllByRole('row')[1]!.children, (cell) => cell.textContent).slice(1, 5)).toEqual(['İşletme askıya alındıPlatform', tenant.name, 'platform@example.test', '203.0.113.7']);
      expect(list.textContent).toContain('Gerekçe: Ödeme gecikti');
      fireEvent.click(screen.getByRole('button', { name: 'Daha eski kayıtları yükle' }));
      expect(await screen.findByRole('alert')).toBeDefined();
      isBroken = false;
      fireEvent.click(screen.getByRole('button', { name: 'Daha eski kayıtları yükle' }));
      expect(await screen.findByText('custom_event')).toBeDefined();
      expect(screen.getByText(/Kişi kaydı yok/)).toBeDefined();
      expect(screen.queryByRole('button', { name: 'Daha eski kayıtları yükle' })).toBeNull();

      change('İşletme ara', 'moda');
      change('Kişinin e-postası', 'ayse');
      fireEvent.click(screen.getByRole('button', { name: 'Ara' }));
      await screen.findByRole('option', { name: suspended.name });
      change('İşletme', 't-2');
      change('Olay', 'login_succeeded');
      await waitFor(() => expect(calls.some((c) => c.url === '/platform/audit?tenantId=t-2&eventType=login_succeeded&actor=ayse')).toBe(true));
      expect(calls.some((c) => c.url === '/platform/tenants?search=moda')).toBe(true);
      change('İşletme ara', 'yok');
      fireEvent.click(screen.getByRole('button', { name: 'Ara' }));
      await waitFor(() => expect(screen.queryByRole('option', { name: tenant.name })).toBeNull());
      expect((screen.getByLabelText('İşletme') as HTMLSelectElement).value).toBe('t-2');
    });

    it('shows an empty result and tolerates malformed details', async () => {
      mockApi();
      render(<App />);
      await openView('Denetim günlüğü');
      expect(await screen.findByText('Bu koşullara uyan kayıt yok.')).toBeDefined();
      expect([describeDetails(null), describeDetails('{bozuk'), describeDetails('{"a":{"b":1},"c":2}')]).toEqual(['', '{bozuk', 'a: {"b":1} · c: 2']);
    });
  });

  describe('health', () => {
    it('shows queue states, totals and the scope of instance numbers', async () => {
      mockApi();
      render(<App />);
      await openView('Sistem sağlığı');
      expect((await screen.findByRole('row', { name: /Anlık olaylar/ })).textContent).toBe('Anlık olaylarGecikiyor412 dk0');
      expect(screen.getByRole('row', { name: /Telefon/ }).textContent).toContain('Normal');
      expect(screen.getByRole('row', { name: /Davet ve parola/ }).textContent).toContain('Başarısız kayıt var');
      expect(screen.getByText('5 personel, 7 müşteri')).toBeDefined();
      expect(screen.getByText('120 istekte')).toBeDefined();
      expect(screen.getByText(/yalnızca bu isteği yanıtlayan sunucuya aittir \(blue/)).toBeDefined();
      expect(queueState({ queue: 'Printing', pending: 1, oldestPendingAtUtc: health.checkedAtUtc, failed: 0 }, health.checkedAtUtc).label).toBe('Normal');
      expect(screen.getByText('Sorun var')).toBeDefined();
      expect(screen.getByText('1 kuyrukta başarısız kayıt var, 1 kuyruk gecikiyor.')).toBeDefined();
      const calm = health.queues.map((q) => ({ ...q, failed: 0, oldestPendingAtUtc: null }));
      expect(overallState({ ...health, queues: calm }).label).toBe('Tüm sistemler çalışıyor');
      expect(overallState({ ...health, queues: [health.queues[0]!] }).label).toBe('Gecikme var');
      expect(overallState({ ...health, queues: calm, isRedisHealthy: false }).detail).toBe('Redis yanıt vermiyor.');
    });

    it('keeps the last numbers with a warning when a refresh fails', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      try {
        let isBroken = false;
        mockApi((c) => (c.url !== '/platform/health' ? undefined : isBroken ? fail(500) : ok({ ...health, isRedisHealthy: false })));
        render(<App />);
        await openView('Sistem sağlığı');
        expect(await screen.findByText('Yanıt yok')).toBeDefined();
        isBroken = true;
        await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
        expect((await screen.findByRole('alert')).textContent).toContain('Sunucuya ulaşılamadı');
        expect(screen.getByText('Yanıt yok')).toBeDefined();
      } finally {
        vi.useRealTimers();
      }
    });
  });

  it('formats and parses values', () => {
    expect(['1500', '1500,5', '0.07', '1.500,00', '-1', ''].map(parseHundredths)).toEqual([150_000, 150_050, 7, null, null, null]);
    expect([hundredths(150_050), percent(250), toSlug(' Kadıköy  Şube! '), toSlug('IŞIK')]).toEqual(['1500,50', '%2,5', 'kadikoy-sube', 'isik']);
    expect([isSlug('a'), isSlug('a-b2'), isSlug('A-b'), isSlug('a--b'), isEmail('a@b.co'), isEmail('a@b')]).toEqual([false, true, false, false, true, false]);
    expect(currentMonth(new Date('2026-12-31T21:30:00Z'))).toBe('2027-01');
    const at = (s: number) => elapsed('2026-01-01T00:00:00Z', new Date(Date.UTC(2026, 0, 1) + s * 1000).toISOString());
    expect([at(45), at(720), at(7200), at(200_000), at(-5)]).toEqual(['45 sn', '12 dk', '2 sa', '2 gün', '0 sn']);
  });
});
