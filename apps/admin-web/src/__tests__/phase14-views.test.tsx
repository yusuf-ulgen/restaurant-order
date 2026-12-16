import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import * as contracts from '@restaurant-order/contracts';
import type { DashboardDto, DayClosingDto, SalesReportDto, StaffMemberDto } from '@restaurant-order/contracts';
import { App } from '../App';
import { AccountLinkView, readAccountLink } from '../auth/AccountLinkView';
import { AuthProvider } from '../auth/AuthContext';
import { AdminConfigProvider } from '../config/AdminConfigContext';
import { BarChart, niceCeiling } from '../reports/BarChart';
import { DashboardView } from '../reports/DashboardView';
import { PRESETS, rangeError, toCsv } from '../reports/reportData';
import { ReportsView } from '../reports/ReportsView';
import { StaffView } from '../staff/StaffView';

interface Call { method: string; url: string; body: unknown; headers: Headers }
type Responder = (call: Call) => Response | undefined;

const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
const fail = (status: number) => new Response(JSON.stringify({ detail: 'english detail' }), { status });

function mockApi(respond: Responder): Call[] {
  const calls: Call[] = [];
  vi.spyOn(contracts, 'fetchWithCsrf').mockImplementation(async (input, init) => {
    const call = { method: init?.method ?? 'GET', url: String(input), body: init?.body ? JSON.parse(String(init.body)) : undefined, headers: new Headers(init?.headers) };
    calls.push(call);
    return respond(call) ?? (call.url.endsWith('/restaurant-config/branches') ? ok([{ id: 'b-1', name: 'Kadıköy' }]) : ok({}));
  });
  return calls;
}

function renderWith(ui: React.ReactElement, role = 'RestaurantAdmin') {
  return render(
    <AuthProvider initialUser={{ userId: 'me', email: 'ben@example.test', role, tenantId: 't', securityVersion: 1 }}>
      <AdminConfigProvider initialBranchId="b-1" initialBranches={[{ id: 'b-1', name: 'Kadıköy', slug: 'k', brandId: 'x', isActive: true, status: 'Active' }]}>{ui}</AdminConfigProvider>
    </AuthProvider>
  );
}

const type = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const click = (name: string | RegExp, scope: HTMLElement = document.body) => fireEvent.click(within(scope).getByRole('button', { name }));

const report: SalesReportDto = {
  currency: 'TRY', from: '2026-12-10', to: '2026-12-11', billCount: 3, grossSalesMinorUnits: 12000, discountsMinorUnits: 1000, netSalesMinorUnits: 10000, taxMinorUnits: 1000,
  serviceChargeMinorUnits: 0, totalSalesMinorUnits: 11000, averageBillMinorUnits: 3667, taxBreakdown: [{ taxRateBasisPoints: 1000, netMinorUnits: 10000, taxMinorUnits: 1000 }],
  payments: [
    { method: 'Cash', paymentCount: 2, collectedMinorUnits: 8000, tipsMinorUnits: 500, refundedMinorUnits: 100, refundedTipsMinorUnits: 50, netMinorUnits: 8350 },
    { method: 'ExternalPos', paymentCount: 1, collectedMinorUnits: 3000, tipsMinorUnits: 0, refundedMinorUnits: 0, refundedTipsMinorUnits: 0, netMinorUnits: 3000 },
  ],
  days: [{ date: '2026-12-10', billCount: 1, totalSalesMinorUnits: 4000 }, { date: '2026-12-11', billCount: 2, totalSalesMinorUnits: 7000 }],
  hours: Array.from({ length: 24 }, (_, hour) => ({ hour, billCount: hour === 20 ? 3 : 0, totalSalesMinorUnits: hour === 20 ? 11000 : 0 })),
  topItems: [{ itemName: '=HYPERLINK("x")', quantity: 4, listAmountMinorUnits: 4000 }, { itemName: 'Kola; büyük', quantity: 1, listAmountMinorUnits: 500 }],
  otherCurrencyBillCount: 0,
};

beforeEach(() => {
  vi.restoreAllMocks();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  window.history.replaceState(null, '', '/');
});

describe('ADM-06 StaffView', () => {
  const member = (overrides: Partial<StaffMemberDto>): StaffMemberDto => ({
    userId: 'u-1', email: 'ayse@example.test', role: 'Waiter', branchId: 'b-1', status: 'Active', createdAtUtc: '2026-12-01T10:00:00Z', displayName: 'Ayşe', isInvitationPending: false, hasPin: true, concurrencyToken: 't-1', ...overrides,
  });
  const list = [
    member({}),
    member({ userId: 'u-2', email: 'mudur@example.test', displayName: null, role: 'BranchManager', hasPin: false }),
    member({ userId: 'u-3', email: 'yeni@example.test', displayName: 'Yeni', isInvitationPending: true }),
    member({ userId: 'u-4', email: 'eski@example.test', displayName: 'Eski', status: 'Suspended' }),
  ];
  const withList = (respond: Responder = () => undefined) => mockApi((c) => respond(c) ?? (c.url.includes('/staff?') ? ok(list) : undefined));

  it('invites staff and explains the hierarchy of roles', async () => {
    const calls = withList();
    renderWith(<StaffView />, 'BranchManager');
    const manager = await screen.findByRole('article', { name: 'mudur@example.test' });
    expect(within(manager).queryByRole('button')).toBeNull();
    expect(screen.getByRole('article', { name: 'Yeni' }).textContent).toContain('Davet bekliyor');

    click('Personel Davet Et');
    const form = screen.getByRole('form', { name: 'Personel davet et' });
    expect(within(form).queryByRole('option', { name: 'Şube Müdürü' })).toBeNull();
    type('E-posta', 'gecersiz');
    click('Davet Gönder', form);
    expect(within(form).getByRole('alert').textContent).toContain('Geçerli');
    type('E-posta', ' ali@example.test ');
    type('Görünen ad', ' Ali ');
    type('Rol', 'Cashier');
    click('Davet Gönder', form);
    expect(await screen.findByText(/ali@example.test adresine davet gönderildi/)).toBeDefined();
    expect(calls.find((c) => c.url.endsWith('/invite'))?.body).toEqual({ email: 'ali@example.test', role: 'Cashier', branchId: 'b-1', displayName: 'Ali' });
  });

  it('edits a record with its concurrency token and reports conflicts', async () => {
    let status = 409;
    const calls = withList((c) => (c.method === 'PUT' ? fail(status) : undefined));
    renderWith(<StaffView />);
    for (const [next, text] of [[403, 'başka bir kullanıcı'], [400, 'yetkiniz yok'], [400, 'kaydedilemedi']] as const) {
      click('Düzenle', await screen.findByRole('article', { name: 'mudur@example.test' }));
      type('Rol', 'Waiter');
      click('Kaydet');
      await waitFor(() => expect(screen.getByRole('alert').textContent).toContain(text));
      await waitFor(() => expect((within(screen.getByRole('article', { name: 'Ayşe' })).getByRole('button', { name: 'Düzenle' }) as HTMLButtonElement).disabled).toBe(false));
      status = next;
    }
    const put = calls.find((c) => c.method === 'PUT');
    expect(put?.headers.get('If-Match')).toBe('"t-1"');
    expect(put?.body).toEqual({ role: 'Waiter', displayName: null, branchId: 'b-1' });
  });

  it('sets a PIN, resends an invitation, suspends and reactivates', async () => {
    const calls = withList();
    renderWith(<StaffView />);
    const article = async (name: string) => screen.findByRole('article', { name });
    const idle = () => waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    click('PIN Belirle', await article('Ayşe'));
    const form = screen.getByRole('form', { name: 'PIN belirle' });
    type('Yeni PIN', '12a');
    click(/PIN'i Kaydet/, form);
    expect(within(form).getByRole('alert').textContent).toContain('4 rakam');
    type('Yeni PIN', '12345');
    type('Yeni PIN (tekrar)', '4321');
    click(/PIN'i Kaydet/, form);
    expect(within(form).getByRole('alert').textContent).toContain('aynı değil');
    type('Yeni PIN (tekrar)', '1234');
    click(/PIN'i Kaydet/, form);
    expect(await screen.findByText('PIN kaydedildi.')).toBeDefined();
    await idle();

    await waitFor(() => expect((screen.getByRole('button', { name: 'Yeniden Davet Et' }) as HTMLButtonElement).disabled).toBe(false));
    click('Yeniden Davet Et', await article('Yeni'));
    expect(await screen.findByText(/Önceki bağlantı artık çalışmaz/)).toBeDefined();

    await waitFor(() => expect((screen.getByRole('button', { name: 'Yeniden Etkinleştir' }) as HTMLButtonElement).disabled).toBe(false));
    click('Yeniden Etkinleştir', await article('Eski'));
    expect(await screen.findByText(/yeniden etkinleştirildi/)).toBeDefined();

    await waitFor(() => expect((within(screen.getByRole('article', { name: 'Ayşe' })).getByRole('button', { name: 'Erişimi Kapat' }) as HTMLButtonElement).disabled).toBe(false));
    click('Erişimi Kapat', await article('Ayşe'));
    click('Vazgeç');
    expect(calls.filter((c) => c.url.endsWith('/u-1/status'))).toHaveLength(0);
    click('Erişimi Kapat', await article('Ayşe'));
    click(/askıya al/);
    expect(await screen.findByText(/erişimi kapatıldı/)).toBeDefined();
    expect(calls.filter((c) => c.method === 'POST').map((c) => [c.url.split('/').slice(-2).join('/'), c.body])).toEqual([
      ['pin/set', { userId: 'u-1', branchId: 'b-1', pin: '1234' }],
      ['u-3/resend-invitation', { branchId: 'b-1' }],
      ['u-4/status', { status: 'Active', branchId: 'b-1' }],
      ['u-1/status', { status: 'Suspended', branchId: 'b-1' }],
    ]);
  });

  it('shows empty and failed lists', async () => {
    mockApi((c) => (c.url.includes('/staff?') ? ok([]) : undefined));
    renderWith(<StaffView />);
    expect(await screen.findByText('Personel yok')).toBeDefined();
    cleanup();
    mockApi((c) => (c.url.includes('/staff?') ? fail(500) : undefined));
    renderWith(<StaffView />);
    expect((await screen.findByRole('alert')).textContent).toContain('yüklenemedi');
  });
});

describe('account links', () => {
  it('reads only the known links', () => {
    expect(readAccountLink('#/accept-invitation?token=abc')).toEqual({ kind: 'invitation', token: 'abc' });
    expect(readAccountLink('#/reset-password')).toEqual({ kind: 'reset', token: '' });
    expect(readAccountLink('#/forgot-password')).toEqual({ kind: 'forgot' });
    expect(readAccountLink('#/system/reports')).toBeNull();
    expect(readAccountLink('')).toBeNull();
  });

  it('accepts an invitation and removes the token from the address bar', async () => {
    window.history.replaceState(null, '', '/#/accept-invitation?token=gizli');
    let status = 400;
    const calls = mockApi((c) => (c.url.endsWith('/accept-invitation') ? (status === 200 ? ok({}) : fail(status)) : c.url.endsWith('/me') ? fail(401) : undefined));
    render(<App />);
    const submit = () => click('Hesabı Oluştur');
    submit();
    expect(screen.getByRole('alert').textContent).toContain('en az 8');
    type('Parola', 'uzun-parola');
    submit();
    expect(screen.getByRole('alert').textContent).toContain('aynı değil');
    type('Parola (tekrar)', 'uzun-parola');
    submit();
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('süresi dolmuş'));
    status = 200;
    await waitFor(() => expect((screen.getByRole('button', { name: 'Hesabı Oluştur' }) as HTMLButtonElement).disabled).toBe(false));
    submit();
    expect(await screen.findByText(/Hesabınız hazır/)).toBeDefined();
    expect(calls.filter((c) => c.method === 'POST').at(-1)?.body).toEqual({ invitationToken: 'gizli', password: 'uzun-parola' });
    click('Giriş ekranına git');
    expect(window.location.hash).toBe('');
    fireEvent(window, new HashChangeEvent('hashchange'));
    expect(await screen.findByRole('button', { name: 'Giriş Yap' })).toBeDefined();
  });

  it('resets a password and requests a reset link', async () => {
    let calls = mockApi(() => undefined);
    const view = render(<AccountLinkView link={{ kind: 'reset', token: 'r-1' }} onDone={vi.fn()} />);
    type('Parola', 'uzun-parola');
    type('Parola (tekrar)', 'uzun-parola');
    click('Parolayı Kaydet');
    expect(await screen.findByText(/Parolanız değişti/)).toBeDefined();
    expect(calls[0]?.body).toEqual({ resetToken: 'r-1', newPassword: 'uzun-parola' });
    view.unmount();

    calls = mockApi((c) => (c.body && (c.body as { email: string }).email === 'x@example.test' ? fail(500) : undefined));
    render(<AccountLinkView link={{ kind: 'forgot' }} onDone={vi.fn()} />);
    click('Bağlantı Gönder');
    expect(screen.getByRole('alert').textContent).toContain('E-posta');
    type('E-posta', 'x@example.test');
    click('Bağlantı Gönder');
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('tamamlanamadı'));
    type('E-posta', 'y@example.test');
    type(/Restoran kodu/, 'kadikoy');
    await waitFor(() => expect((screen.getByRole('button', { name: 'Bağlantı Gönder' }) as HTMLButtonElement).disabled).toBe(false));
    click('Bağlantı Gönder');
    expect(await screen.findByText(/sıfırlama bağlantısı e-posta/)).toBeDefined();
    expect(calls.at(-1)?.body).toEqual({ email: 'y@example.test', tenantSlug: 'kadikoy' });
    cleanup();
    render(<AccountLinkView link={{ kind: 'invitation', token: '' }} onDone={vi.fn()} />);
    expect(screen.getByRole('alert').textContent).toContain('Bağlantı eksik');
  });
});

describe('ADM-01 DashboardView', () => {
  const dashboard: DashboardDto = {
    generatedAtUtc: '2026-12-11T18:00:00Z', openTableCount: 4, billRequestedTableCount: 1, tableCount: 12, outOfStockItemCount: 2, today: report,
    queues: [{ queue: 'Kitchen', waitingTicketCount: 3, oldestWaitMinutes: 14, averagePreparationMinutes: 9 }, { queue: 'Bar', waitingTicketCount: 0, oldestWaitMinutes: 0, averagePreparationMinutes: null }],
  };

  it('shows live figures and keeps the last values when the connection drops', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let online = true;
    mockApi((c) => (c.url.endsWith('/dashboard') ? (online ? ok(dashboard) : fail(503)) : undefined));
    renderWith(<DashboardView />);
    expect(await screen.findByText('4 / 12')).toBeDefined();
    for (const text of ['1 masa hesap bekliyor', 'En eskisi 14 dk · Ortalama hazırlık 9 dk', '3 kapanan hesap']) expect(screen.getByText(text)).toBeDefined();
    online = false;
    await vi.advanceTimersByTimeAsync(31_000);
    expect((await screen.findByRole('alert')).textContent).toContain('güncel olmayabilir');
    expect(screen.getByText('4 / 12')).toBeDefined();
    online = true;
    click('Tekrar Dene');
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
  });

  it('offers a retry when nothing could be loaded', async () => {
    mockApi((c) => (c.url.endsWith('/dashboard') ? fail(500) : undefined));
    renderWith(<DashboardView />);
    expect((await screen.findByRole('alert')).textContent).toContain('yüklenemedi');
  });
});

describe('ADM-08 reports', () => {
  const closing: DayClosingDto = {
    id: 'z', sequenceNumber: 5, closedAtUtc: '2026-12-11T22:00:00Z', closedByUserId: 'u-1',
    report: {
      currency: 'TRY', closedBillCount: 3, voidedBillCount: 0, grossSalesMinorUnits: 12000, discountsMinorUnits: 1000, netSalesMinorUnits: 10000, taxMinorUnits: 1000, serviceChargeMinorUnits: 0, totalSalesMinorUnits: 11000,
      taxBreakdown: [], payments: report.payments, waiterTips: [{ staffUserId: 'u-1', tipsMinorUnits: 200 }], tipPoolMinorUnits: 300, tipPoolShares: [{ staffUserId: '12345678-x', minutesWorked: 60, amountMinorUnits: 300 }],
      cash: { openingFloatMinorUnits: 0, expectedMinorUnits: 100, countedMinorUnits: 90, differenceMinorUnits: -10 },
    },
  };
  const routes = (overrides: Responder = () => undefined): Responder => (c) =>
    overrides(c) ??
    (c.url.includes('/sales?') ? ok(report)
    : c.url.includes('/reports/branches?') ? ok([{ branchId: 'b-1', branchName: 'Kadıköy', currency: 'TRY', billCount: 3, totalSalesMinorUnits: 11000, averageBillMinorUnits: 3667 }, { branchId: 'b-2', branchName: 'Moda', currency: 'TRY', billCount: 0, totalSalesMinorUnits: 0, averageBillMinorUnits: 0 }])
    : c.url.includes('/day-closings') ? ok([closing])
    : c.url.includes('/staff?') ? ok([{ userId: 'u-1', email: 'a@example.test', displayName: 'Zeynep' }]) : undefined);

  it('shows sales, tax, payments, branch comparison and Z reports', async () => {
    const calls = mockApi(routes());
    renderWith(<ReportsView />);
    expect(await screen.findByRole('table', { name: 'Şube karşılaştırması' })).toBeDefined();
    expect(screen.getByRole('table', { name: 'Vergi dökümü' }).textContent).toContain('KDV %10');
    expect(screen.getByRole('table', { name: 'Tahsilat' }).textContent).toContain('1,50');
    expect(await screen.findByText(/kapatan: Zeynep/)).toBeDefined();
    expect(screen.getByText('Havuz payı · Personel 12345678')).toBeDefined();

    click('Bugün');
    await waitFor(() => expect(calls.filter((c) => c.url.includes('/sales?')).length).toBeGreaterThan(1));
    type('Başlangıç', '2026-01-01');
    type('Bitiş', '2026-12-01');
    expect(screen.getByRole('alert').textContent).toContain('92 gün');
    expect(calls.some((c) => c.url.includes('from=2026-01-01&to=2026-12-01'))).toBe(false);
  });

  it('hides the comparison from branch managers and reports errors', async () => {
    const calls = mockApi(routes((c) => (c.url.includes('/sales?') ? ok({ ...report, otherCurrencyBillCount: 2 }) : undefined)));
    renderWith(<ReportsView />, 'BranchManager');
    expect(await screen.findByText(/2 hesap farklı para biriminde/)).toBeDefined();
    expect(calls.some((c) => c.url.includes('/reports/branches?'))).toBe(false);
    cleanup();

    let broken = true;
    mockApi(routes((c) => (broken && (c.url.includes('/sales?') || c.url.includes('/day-closings')) ? fail(500) : undefined)));
    renderWith(<ReportsView />);
    expect((await screen.findByRole('alert')).textContent).toContain('yüklenemedi');
    broken = false;
    click('Tekrar Dene');
    expect(await screen.findByRole('table', { name: 'Tahsilat' })).toBeDefined();
  });

  it('downloads a CSV that cannot run formulas', async () => {
    const csv = toCsv(report, 'Kadıköy');
    expect(csv.startsWith('\uFEFF')).toBe(true);
    for (const row of ['Toplam satış;110,00', 'KDV %10;10,00', 'Nakit;2;80,00;5,00;1,50', '11.12.2026;2;70,00', `"'=HYPERLINK(""x"")";4;40,00`, '"Kola; büyük";1;5,00']) expect(csv).toContain(row);
    expect(csv).not.toMatch(/(^|;|\n)"?=/);

    mockApi(routes());
    const createUrl = vi.fn(() => 'blob:x');
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: createUrl, revokeObjectURL: vi.fn() }));
    const clicked = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    renderWith(<ReportsView />);
    fireEvent.click(await screen.findByRole('button', { name: 'CSV olarak indir' }));
    expect(createUrl).toHaveBeenCalled();
    expect(clicked).toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it('computes presets, range errors and axis ceilings', () => {
    const today = new Date(2026, 2, 1);
    expect(PRESETS.map((p) => p.range(today))).toEqual([
      { from: '2026-03-01', to: '2026-03-01' }, { from: '2026-02-28', to: '2026-02-28' }, { from: '2026-02-23', to: '2026-03-01' },
      { from: '2026-01-31', to: '2026-03-01' }, { from: '2026-03-01', to: '2026-03-01' },
    ]);
    expect(rangeError({ from: '', to: '2026-01-01' })).toContain('seçin');
    expect(rangeError({ from: '2026-01-02', to: '2026-01-01' })).toContain('önce');
    expect(rangeError({ from: '2026-01-01', to: '2026-04-02' })).toBeNull();
    expect([0, 1, 130, 700, 1000].map(niceCeiling)).toEqual([1, 1, 200, 1000, 1000]);
  });

  it('shows the exact value of the hovered bar and a table view', () => {
    render(<BarChart title="Satış" valueHeader="Tutar" formatTick={String} formatValue={(v) => `${v} TL`} points={[{ key: 'a', label: 'A', title: 'Birinci', value: 5, detail: '1 hesap' }, { key: 'b', label: 'B', title: 'İkinci', value: 0 }]} />);
    const [first] = screen.getAllByTestId('chart-band');
    fireEvent.mouseEnter(first!);
    const tooltip = document.querySelector('[role="tooltip"]');
    expect(tooltip?.textContent).toBe('Birinci5 TL1 hesap');
    fireEvent.mouseLeave(first!.parentElement!.parentElement!);
    expect(document.querySelector('[role="tooltip"]')).toBeNull();
    expect(screen.getByText('İkinci').closest('tr')?.textContent).toContain('0 TL');
  });
});
