import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { PrintingStatusDto, PrintJobDto } from '@restaurant-order/contracts';
import { findCall, installFetchMock, json, makeOrder, problem, RouteHandler } from '../../floor/__tests__/floorTestHarness';
import { PrintBillButton } from '../PrintBillButton';
import { PrintingIndicator } from '../PrintingIndicator';
import { SessionRounds } from '../SessionRounds';

const healthy: PrintingStatusDto = { isConfigured: true, isBridgeOnline: true, problemJobCount: 0, waitingJobCount: 0 };
const makeJob = (overrides: Partial<PrintJobDto> = {}): PrintJobDto => ({
  id: 'j-1', kind: 'StationTicket', title: 'Masa 5 · Bar · Tur 1', status: 'Failed', printerName: 'Bar yazıcısı', attemptCount: 3, lastError: 'PAPER_OUT',
  needsAttention: true, isReprint: false, createdAtUtc: '2026-12-16T18:00:00Z', ...overrides,
});

beforeEach(() => vi.restoreAllMocks());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('PrintingIndicator', () => {
  function renderIndicator(state: { status: unknown; jobs: PrintJobDto[] }, handler: RouteHandler = () => undefined) {
    const calls = installFetchMock((c) => handler(c) ?? (c.url.endsWith('/status') ? json(state.status) : c.url.includes('/jobs?') ? json(state.jobs) : undefined));
    const view = render(<PrintingIndicator branchId="b-1" />);
    return { calls, refresh: (revision: string) => view.rerender(<PrintingIndicator branchId="b-1" revision={revision} />) };
  }

  it('yazıcı tanımlı değilse görünmez', async () => {
    const { calls } = renderIndicator({ status: { ...healthy, isConfigured: false }, jobs: [] });
    await waitFor(() => expect(calls).toHaveLength(2));
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('sorunsuz durumu gösterir, yeni olayda kendiliğinden yenilenir', async () => {
    const state = { status: healthy, jobs: [] as PrintJobDto[] };
    const { refresh } = renderIndicator(state);
    fireEvent.click(await screen.findByRole('button', { name: 'Yazıcılar' }));
    expect(screen.getByText('Basılamayan fiş yok.')).toBeTruthy();
    expect(screen.getByText('Yazdırma köprüsü bağlı.')).toBeTruthy();

    state.status = { ...healthy, problemJobCount: 1 };
    state.jobs = [makeJob()];
    refresh('olay-1');
    expect(await screen.findByText(/kâğıt bitti/)).toBeTruthy();
    expect(screen.getByText('Yazıcı sorunu (1)')).toBeTruthy();
  });

  it('kopuk köprüyü ve bekleyen fişleri bildirir', async () => {
    renderIndicator({ status: { ...healthy, isBridgeOnline: false, waitingJobCount: 2 }, jobs: [] });
    fireEvent.click(await screen.findByRole('button', { name: 'Yazıcı sorunu (2)' }));
    expect(screen.getByRole('alert').textContent).toContain('köprüsü bağlı değil');
    expect(screen.getByText('2 fiş basılmayı bekliyor.')).toBeTruthy();
  });

  it('belirsiz fişte uyarır; yeniden basar veya kapatır', async () => {
    const state = { status: { ...healthy, problemJobCount: 2 }, jobs: [makeJob({ status: 'Uncertain', lastError: 'CONNECTION_LOST' }), makeJob({ id: 'j-2', title: 'Hesap · Masa 2', lastError: 'X' })] };
    let attempt = 0;
    const { calls } = renderIndicator(state, (c) => {
      if (c.method !== 'POST') return undefined;
      attempt++;
      if (attempt === 1) throw new TypeError('network');
      state.jobs = state.jobs.slice(1);
      return json(makeJob());
    });
    fireEvent.click(await screen.findByRole('button', { name: /Yazıcı sorunu/ }));
    const item = await screen.findByRole('listitem', { name: 'Masa 5 · Bar · Tur 1' });
    expect(item.textContent).toContain('Fiş çıkmış olabilir');
    fireEvent.click(within(item).getByRole('button', { name: 'Yeniden Bas' }));
    expect((await screen.findByRole('alert')).textContent).toContain('Yeniden deneyin');
    await waitFor(() => expect((within(item).getByRole('button', { name: 'Yeniden Bas' }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(within(item).getByRole('button', { name: 'Yeniden Bas' }));
    await waitFor(() => expect(screen.queryByRole('listitem', { name: 'Masa 5 · Bar · Tur 1' })).toBeNull());
    // Yanıtı kaybolan istek aynı anahtarla yinelenir; fiş iki kez basılmaz.
    const keys = calls.filter((c) => c.url.endsWith('/j-1/reprint')).map((c) => c.headers['idempotency-key']);
    expect(keys).toHaveLength(2);
    expect(keys[0]).toBe(keys[1]);

    const other = screen.getByRole('listitem', { name: 'Hesap · Masa 2' });
    expect(other.textContent).toContain('Fiş basılamadı.');
    await waitFor(() => expect((within(other).getByRole('button', { name: 'Listeden kaldır' }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(within(other).getByRole('button', { name: 'Listeden kaldır' }));
    expect(await screen.findByText('Basılamayan fiş yok.')).toBeTruthy();
    expect(findCall(calls, 'POST', '/jobs/j-2/resolve')).toBeTruthy();
  });

  it('durumu düzenli sorar ve bağlantı hatasında son bilgiyi korur', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let fail = false;
    const { calls } = renderIndicator({ status: healthy, jobs: [] }, () => {
      if (fail) throw new TypeError('network');
      return undefined;
    });
    expect(await screen.findByRole('button', { name: 'Yazıcılar' })).toBeTruthy();
    fail = true;
    await vi.advanceTimersByTimeAsync(61_000);
    expect(calls.length).toBeGreaterThanOrEqual(4);
    expect(screen.getByRole('button', { name: 'Yazıcılar' })).toBeTruthy();
  });
});

describe('SessionRounds', () => {
  function renderRounds(handler: RouteHandler, status: unknown = healthy, servable: unknown = ['item-1']) {
    const calls = installFetchMock((c) => handler(c) ?? (c.url.endsWith('/servable-items') ? json(servable) : c.url.endsWith('/status') ? json(status) : undefined));
    const onChanged = vi.fn().mockResolvedValue(undefined);
    render(<SessionRounds branchId="b-1" sessionId="sess-1" orders={[makeOrder()]} onCancelItem={vi.fn()} onChanged={onChanged} />);
    return { calls, onChanged };
  }

  it('yalnızca sunucunun izin verdiği kalemi servis eder', async () => {
    const { calls, onChanged } = renderRounds((c) => (c.method === 'POST' ? json(makeOrder()) : undefined));
    fireEvent.click(await screen.findByRole('button', { name: 'Adana Kebap Servis Edildi' }));
    expect(screen.queryByRole('button', { name: 'Ayran Servis Edildi' })).toBeNull();
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    expect(findCall(calls, 'POST', '/orders/order-1/items/item-1/serve')).toBeTruthy();
  });

  it('servis çakışmasını ve başka hataları açıklar', async () => {
    let status = 409;
    renderRounds((c) => (c.method === 'POST' ? problem(status, 'english') : undefined));
    fireEvent.click(await screen.findByRole('button', { name: 'Adana Kebap Servis Edildi' }));
    expect((await screen.findByRole('alert')).textContent).toContain('durumu değişmiş');
    status = 500;
    await waitFor(() => expect((screen.getByRole('button', { name: 'Adana Kebap Servis Edildi' }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole('button', { name: 'Adana Kebap Servis Edildi' }));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('işaretlenemedi'));
  });

  it('hazırlık fişini yeniden yazdırır', async () => {
    const { calls } = renderRounds((c) => (c.method === 'POST' ? json([makeJob()]) : undefined));
    fireEvent.click(await screen.findByRole('button', { name: 'Hazırlık Fişini Yeniden Yazdır' }));
    expect((await screen.findByRole('status')).textContent).toContain('Tur 1 fişi');
    expect(findCall(calls, 'POST', '/orders/order-1/reprint')?.headers['idempotency-key']).toBeTruthy();
  });

  it('yazıcı tanımlı değilse veya ek bilgiler alınamazsa yalnızca siparişi gösterir', async () => {
    const { calls } = renderRounds((c) => (c.url.endsWith('/servable-items') ? problem(500, 'x') : undefined), { ...healthy, isConfigured: false });
    await waitFor(() => expect(calls).toHaveLength(2));
    expect(screen.getByText(/Adana Kebap/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Yazdır/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Servis Edildi/ })).toBeNull();
  });
});

describe('PrintBillButton', () => {
  it('hesabı yazdırır; yazıcı yoksa veya yetki yoksa açıklar', async () => {
    let response = () => json([makeJob({ kind: 'Bill' })]);
    const calls = installFetchMock(() => response());
    render(<PrintBillButton branchId="b-1" sessionId="sess-1" />);
    const click = () => fireEvent.click(screen.getByRole('button', { name: 'Hesabı Yazdır' }));
    click();
    expect((await screen.findByRole('status')).textContent).toContain('yazdırılıyor');
    expect(findCall(calls, 'POST', '/sessions/sess-1/bill')).toBeTruthy();
    for (const [status, text] of [[400, 'etkin yazıcı yok'], [403, 'yetkiniz yok']] as const) {
      response = () => problem(status, 'english');
      await waitFor(() => expect((screen.getByRole('button') as HTMLButtonElement).disabled).toBe(false));
      click();
      await waitFor(() => expect(screen.getByRole('alert').textContent).toContain(text));
    }
  });
});
