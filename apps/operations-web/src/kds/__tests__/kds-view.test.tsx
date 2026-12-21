import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { RealtimeEventsOptions } from '@restaurant-order/ui';
import type { EventEnvelope, KdsStockItemDto, KdsTicketDto, UserPrincipalDto } from '@restaurant-order/contracts';
import { App } from '../../App';
import { getKdsTimer } from '../kdsTimer';
import { findCall, installFetchMock, json, problem, type RouteHandler } from '../../floor/__tests__/floorTestHarness';

const realtime = vi.hoisted(() => ({ options: undefined as RealtimeEventsOptions | undefined, play: vi.fn() }));
vi.mock('@restaurant-order/ui', async () => ({
  ...(await vi.importActual('@restaurant-order/ui')),
  useRealtimeEvents: (options: RealtimeEventsOptions) => {
    realtime.options = options;
    return { status: 'connected' };
  },
  useAudioChime: () => ({ isMuted: false, toggleMute: vi.fn(), playChime: realtime.play }),
  PushNotificationBanner: () => null,
}));

const terminal = { terminalId: 't', tenantId: 'tenant', branchId: 'branch', terminalName: 'Ocak 1', deviceIdentifier: 'd', isActive: true };
const staff = (role: string) =>
  ({ userId: 'u', email: 'x@example.invalid', role, tenantId: 'tenant', branchId: 'branch', securityVersion: 1 }) as UserPrincipalDto;

const makeTicket = (overrides: Partial<KdsTicketDto> = {}): KdsTicketDto => ({
  id: 'ticket-1',
  orderId: 'order-1',
  tableId: 'table-1',
  tableNumber: 'B-7',
  roundNumber: 2,
  orderSource: 'Customer',
  queue: 'Kitchen',
  stationId: 'station-1',
  stationName: 'Izgara',
  status: 'Queued',
  recallCount: 0,
  concurrencyToken: 'token-1',
  createdAtUtc: new Date().toISOString(),
  items: [
    {
      id: 'item-1', menuItemId: 'm-1', itemName: 'Burger', variantName: 'Çift Köfte', quantity: 2,
      customerNote: 'Fıstık alerjisi', status: 'Submitted', modifiers: [{ groupName: 'Peynir', optionName: 'Kaşar' }],
    },
    { id: 'item-2', menuItemId: 'm-2', itemName: 'Pizza', quantity: 1, status: 'Cancelled', modifiers: [] },
  ],
  ...overrides,
});

const withStatus = (status: string, overrides: Partial<KdsTicketDto> = {}) => {
  const ticket = makeTicket(overrides);
  return { ...ticket, items: ticket.items.map((i, index) => (index === 0 ? { ...i, status } : i)) };
};

interface ServerState {
  active: KdsTicketDto[];
  completed?: KdsTicketDto[];
  stock?: KdsStockItemDto[];
  total?: number;
  serverTime?: string;
}

function renderKds(state: ServerState, role = 'Kitchen', extra: RouteHandler = () => undefined) {
  const calls = installFetchMock((call) => {
    const override = extra(call);
    if (override) return override;
    if (call.url.includes('/kds/') && call.url.includes('/tickets?')) {
      const tickets = call.url.includes('view=Completed') ? state.completed ?? [] : state.active;
      return json({
        queue: 'Kitchen', serverTimeUtc: state.serverTime ?? new Date().toISOString(), totalCount: state.total ?? tickets.length, tickets,
      });
    }
    if (call.url.includes('/stock-items')) return json(state.stock ?? []);
    if (call.url.endsWith('/status')) return json({ branchId: 'branch', tables: [] });
    return json([]);
  });
  render(<App initialTerminal={terminal} initialStaff={staff(role)} />);
  return calls;
}

const emit = (type: string) =>
  act(() => {
    realtime.options?.onEvent?.({ event_id: crypto.randomUUID(), event_type: type, data: {} } as EventEnvelope<unknown>, {
      isCatchUp: false, isLive: true,
    });
  });

beforeEach(() => {
  vi.restoreAllMocks();
  realtime.play.mockClear();
  localStorage.clear();
});
afterEach(cleanup);

describe('KDS timer', () => {
  it('uses the documented 10 and 20 minute boundaries with a text label', () => {
    const now = Date.parse('2026-12-16T12:00:00Z');
    const at = (seconds: number) => getKdsTimer(new Date(now - seconds * 1000).toISOString(), now);
    expect(at(599)).toEqual({ minutes: 9, level: 'fresh', label: 'Yeni' });
    expect(at(600)).toEqual({ minutes: 10, level: 'warning', label: 'Bekliyor' });
    expect(at(1200).level).toBe('warning');
    expect(at(1201)).toEqual({ minutes: 20, level: 'late', label: 'Gecikti' });
    expect(at(-60)).toEqual({ minutes: 0, level: 'fresh', label: 'Yeni' });
  });
});

describe('KDS-01/02 board', () => {
  it('shows ticket details without prices and highlights notes, modifiers and cancelled items', async () => {
    renderKds({ active: [makeTicket()] });
    const card = await screen.findByRole('article', { name: 'Masa B-7, Tur 2' });
    const text = card.textContent ?? '';
    for (const expected of ['2x Burger (Çift Köfte)', '+ Peynir: Kaşar', 'Not: Fıstık alerjisi', 'Izgara', 'QR', 'İptal', 'Sırada']) {
      expect(text).toContain(expected);
    }
    expect(text).not.toContain('₺');
    expect(screen.getByRole('heading', { level: 1, name: 'Mutfak Ekranı' })).toBeDefined();
    // Mutfak personeli salon ekranına veya bar kuyruğuna geçemez.
    expect(screen.queryByRole('button', { name: 'Salona Dön' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Bar' })).toBeNull();
  });

  it('derives the timer from server time so a wrong device clock does not hide delays', async () => {
    const created = '2026-01-01T10:00:00Z';
    renderKds({ active: [makeTicket({ createdAtUtc: created })], serverTime: '2026-01-01T10:25:00Z' });
    const card = await screen.findByTestId('kds-ticket-ticket-1');
    expect(card.getAttribute('data-timer-level')).toBe('late');
    expect(card.textContent).toContain('25 dk');
    expect(card.textContent).toContain('Gecikti');
  });

  it('walks a ticket from acknowledge to item-ready, item recall and completion', async () => {
    const state: ServerState = { active: [makeTicket()] };
    let token = 1;
    const calls = renderKds(state, 'Kitchen', (call) => {
      if (call.method !== 'POST') return undefined;
      const next = { concurrencyToken: `token-${++token}` };
      const updated = call.url.endsWith('/acknowledge') || call.url.endsWith('/recall')
        ? withStatus('InPreparation', { ...next, status: 'Acknowledged', recallCount: call.url.endsWith('/recall') ? 1 : 0 })
        : (call.body as { itemId: string | null }).itemId
          ? withStatus('Ready', { ...next, status: 'Acknowledged' })
          : withStatus('Ready', { ...next, status: 'Ready' });
      state.active = updated.status === 'Ready' ? [] : [updated];
      return json(updated);
    });

    fireEvent.click(await screen.findByRole('button', { name: 'Hazırlığa Al' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Burger Hazır' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Burger Geri Al' }));
    expect(await screen.findByText('Geri çağrıldı ×1')).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Fişi Tamamla' }));
    expect(await screen.findByText('Bekleyen Fiş Yok')).toBeDefined();

    const posts = calls.filter((c) => c.method === 'POST');
    expect(posts.map((c) => c.url.split('/').pop())).toEqual(['acknowledge', 'ready', 'recall', 'ready']);
    expect(posts.map((c) => c.headers['if-match'])).toEqual(['"token-1"', '"token-2"', '"token-3"', '"token-4"']);
    expect(posts.map((c) => (c.body as { itemId: string | null }).itemId)).toEqual([null, 'item-1', 'item-1', null]);
  });

  it('explains a conflict, reloads the queue and lets the message be dismissed', async () => {
    const state: ServerState = { active: [makeTicket()] };
    renderKds(state, 'Kitchen', (call) => {
      if (call.method !== 'POST') return undefined;
      state.active = [];
      return problem(409, 'stale');
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Hazırlığa Al' }));
    expect((await screen.findByRole('alert')).textContent).toContain('Fiş bu sırada değişti');
    expect(await screen.findByText('Bekleyen Fiş Yok')).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Kapat' }));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('reports server and network failures of an action without changing the ticket', async () => {
    let mode: 'forbidden' | 'network' = 'forbidden';
    renderKds({ active: [makeTicket()] }, 'Kitchen', (call) => {
      if (call.method !== 'POST') return undefined;
      if (mode === 'network') throw new TypeError('down');
      return problem(403, 'Yetkiniz yok.');
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Hazırlığa Al' }));
    expect((await screen.findByRole('alert')).textContent).toContain('Yetkiniz yok.');
    mode = 'network';
    fireEvent.click(screen.getByRole('button', { name: 'Hazırlığa Al' }));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('fiş değiştirilmedi'));
    expect(screen.getByTestId('kds-ticket-ticket-1')).toBeDefined();
  });

  it('keeps tickets on screen and warns when a refresh fails, then recovers', async () => {
    let fail = false;
    renderKds({ active: [makeTicket()] }, 'Kitchen', (call) => (fail && call.url.includes('/tickets?') ? problem(503, 'down') : undefined));
    await screen.findByTestId('kds-ticket-ticket-1');
    fail = true;
    emit('order.created');
    expect(await screen.findByText(/Fişler güncel olmayabilir/)).toBeDefined();
    expect(screen.getByTestId('kds-ticket-ticket-1')).toBeDefined();
    fail = false;
    fireEvent.click(screen.getByRole('button', { name: 'Yenile' }));
    await waitFor(() => expect(screen.queryByText(/Fişler güncel olmayabilir/)).toBeNull());
  });

  it('chimes only when a live event brings a ticket that was not on the board before', async () => {
    const state: ServerState = { active: [makeTicket()] };
    const calls = renderKds(state);
    await screen.findByTestId('kds-ticket-ticket-1');
    expect(realtime.play).not.toHaveBeenCalled();

    const before = calls.length;
    emit('order.item_status_changed');
    await waitFor(() => expect(calls.length).toBeGreaterThan(before));
    expect(realtime.play).not.toHaveBeenCalled();

    state.active = [makeTicket(), makeTicket({ id: 'ticket-2', tableNumber: 'B-8' })];
    emit('order.created');
    await screen.findByTestId('kds-ticket-ticket-2');
    expect(realtime.play).toHaveBeenCalledTimes(1);
  });

  it('ignores a slow response for a queue that is no longer selected', async () => {
    let releaseKitchen: ((r: Response) => void) | undefined;
    renderKds({ active: [] }, 'BranchManager', (call) => {
      if (!call.url.includes('/tickets?')) return undefined;
      if (call.url.includes('queue=Kitchen')) return new Promise<Response>((resolve) => { releaseKitchen = resolve; });
      return json({ queue: 'Bar', serverTimeUtc: new Date().toISOString(), totalCount: 1, tickets: [makeTicket({ id: 'bar-ticket', queue: 'Bar', tableNumber: 'BAR-1' })] });
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Mutfak / Bar' }));
    await waitFor(() => expect(releaseKitchen).toBeDefined());
    fireEvent.click(screen.getByRole('button', { name: 'Bar' }));
    await screen.findByTestId('kds-ticket-bar-ticket');
    await act(async () => {
      releaseKitchen!(json({ queue: 'Kitchen', serverTimeUtc: new Date().toISOString(), totalCount: 1, tickets: [makeTicket()] }));
    });
    expect(screen.queryByTestId('kds-ticket-ticket-1')).toBeNull();
    expect(screen.getByTestId('kds-ticket-bar-ticket')).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: 'Salona Dön' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Garson & Operasyon' })).toBeDefined();
  });

  it('warns when the queue is longer than the returned page', async () => {
    renderKds({ active: [makeTicket()], total: 240 });
    expect(await screen.findByText('En eski 1 fiş gösteriliyor; toplam 240 açık fiş var.')).toBeDefined();
  });

  it('locks the terminal and clears tickets when the session is revoked', async () => {
    renderKds({ active: [makeTicket()] });
    await screen.findByTestId('kds-ticket-ticket-1');
    act(() => realtime.options?.onSessionClosed?.());
    expect(await screen.findByRole('heading', { name: 'Personel PIN Girişi' })).toBeDefined();
    expect(screen.queryByTestId('kds-ticket-ticket-1')).toBeNull();
  });
});

describe('KDS role routing', () => {
  it('opens the bar queue directly for bar staff', async () => {
    const calls = renderKds({ active: [] }, 'Bar');
    expect(await screen.findByRole('heading', { level: 1, name: 'Bar Ekranı' })).toBeDefined();
    expect(findCall(calls, 'GET', 'queue=Kitchen')).toBeUndefined();
  });

  it('keeps the restaurant admin read-only and hides KDS from waiters', async () => {
    renderKds({ active: [makeTicket()], completed: [makeTicket({ id: 'done', status: 'Ready' })] }, 'RestaurantAdmin');
    fireEvent.click(await screen.findByRole('button', { name: 'Mutfak / Bar' }));
    await screen.findByTestId('kds-ticket-ticket-1');
    expect(screen.queryByRole('button', { name: 'Hazırlığa Al' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Geri Çağır' }));
    await screen.findByTestId('kds-completed-done');
    expect(screen.queryByRole('button', { name: 'Fişi Geri Çağır' })).toBeNull();

    cleanup();
    renderKds({ active: [] }, 'Waiter');
    await screen.findByRole('heading', { level: 1, name: 'Garson & Operasyon' });
    expect(screen.queryByRole('button', { name: 'Mutfak / Bar' })).toBeNull();
  });
});

describe('KDS-03 recall window', () => {
  it('recalls an unserved ticket and never offers recall for a served one', async () => {
    const state: ServerState = {
      active: [],
      completed: [
        makeTicket({ id: 'waiting', status: 'Ready', readyAtUtc: new Date().toISOString(), recallCount: 1, lastRecalledAtUtc: new Date().toISOString() }),
        makeTicket({ id: 'served', status: 'Completed' }),
      ],
    };
    const calls = renderKds(state, 'Kitchen', (call) => {
      if (call.method !== 'POST') return undefined;
      const updated = withStatus('InPreparation', { id: 'waiting', status: 'Acknowledged', recallCount: 2 });
      state.active = [updated];
      state.completed = [];
      return json(updated);
    });
    await screen.findByText('Bekleyen Fiş Yok');
    fireEvent.click(screen.getByRole('button', { name: 'Geri Çağır' }));
    const waiting = await screen.findByTestId('kds-completed-waiting');
    expect(waiting.textContent).toContain('1 kez geri çağrıldı');
    expect(within(screen.getByTestId('kds-completed-served')).queryByRole('button')).toBeNull();

    fireEvent.click(within(waiting).getByRole('button', { name: 'Fişi Geri Çağır' }));
    expect(await screen.findByTestId('kds-ticket-waiting')).toBeDefined();
    expect(await screen.findByText('Tamamlanan Fiş Yok')).toBeDefined();
    expect(findCall(calls, 'POST', '/tickets/waiting/recall')).toBeDefined();
    expect(realtime.play).not.toHaveBeenCalled();
  });

  it('reports when completed tickets cannot be loaded', async () => {
    renderKds({ active: [] }, 'Kitchen', (call) => (call.url.includes('view=Completed') ? problem(500, 'x') : undefined));
    fireEvent.click(await screen.findByRole('button', { name: 'Geri Çağır' }));
    expect((await screen.findByRole('alert')).textContent).toContain('Tamamlanan fişler alınamadı.');
  });
});

describe('KDS-04 quick 86', () => {
  const stockItem = (isAvailable: boolean, token: string): KdsStockItemDto => ({
    menuId: 'menu', menuItemId: 'm-1', itemName: 'İskender', categoryName: 'Ana Yemek', isAvailable, concurrencyToken: token,
  });

  it('marks an item sold out with one tap and restocks it with the refreshed token', async () => {
    const state: ServerState = { active: [], stock: [stockItem(true, 'a')] };
    const calls = renderKds(state, 'Kitchen', (call) => {
      if (call.method !== 'POST') return undefined;
      state.stock = [call.url.endsWith('/quick-86') ? stockItem(false, 'b') : stockItem(true, 'c')];
      return json({});
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Stok (86)' }));
    fireEvent.change(await screen.findByLabelText('Ürün ara'), { target: { value: 'pizza' } });
    expect(await screen.findByText('Ürün Bulunamadı')).toBeDefined();
    fireEvent.change(screen.getByLabelText('Ürün ara'), { target: { value: 'iskender' } });

    fireEvent.click(await screen.findByRole('button', { name: 'İskender: Tükendi işaretle' }));
    fireEvent.click(await screen.findByRole('button', { name: 'İskender: Satışa aç' }));
    await screen.findByRole('button', { name: 'İskender: Tükendi işaretle' });

    const quick86 = findCall(calls, 'POST', '/menus/menu/items/m-1/quick-86');
    expect(quick86?.headers['if-match']).toBe('"a"');
    expect(quick86?.body).toEqual({ reasonCode: 'SoldOut' });
    expect(findCall(calls, 'POST', '/menus/menu/items/m-1/restock')?.headers['if-match']).toBe('"b"');
  });

  it('shows conflicts, server messages and load errors', async () => {
    let response = problem(409, 'stale');
    let failLoad = false;
    renderKds({ active: [], stock: [stockItem(true, 'a')] }, 'Kitchen', (call) => {
      if (call.method === 'POST') return response;
      return failLoad && call.url.includes('/stock-items') ? problem(500, 'x') : undefined;
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Stok (86)' }));
    fireEvent.click(await screen.findByRole('button', { name: 'İskender: Tükendi işaretle' }));
    expect((await screen.findByRole('alert')).textContent).toContain('liste yenilendi');

    response = problem(403, 'Bu istasyon için yetkiniz yok.');
    await waitFor(() => expect(screen.getByRole('button', { name: 'İskender: Tükendi işaretle' })).toHaveProperty('disabled', false));
    fireEvent.click(screen.getByRole('button', { name: 'İskender: Tükendi işaretle' }));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('Bu istasyon için yetkiniz yok.'));

    failLoad = true;
    emit('menu.item_availability_changed');
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('Ürün listesi alınamadı.'));
  });
});

describe('Waiter delivery of ready items', () => {
  const ready = {
    orderId: 'order-1', itemId: 'item-1', diningSessionId: 'sess-1', tableId: 'table-1', tableNumber: 'B-7', roundNumber: 1,
    itemName: 'Burger', quantity: 1, status: 'Ready', createdAtUtc: new Date().toISOString(),
  };

  async function openReadyTab(role: string, respond: () => Response) {
    let items = [ready];
    const calls = renderKds({ active: [] }, role, (call) => {
      if (call.url.includes('/ready-items')) return json(items);
      if (call.method === 'POST' && call.url.endsWith('/serve')) {
        items = [];
        return respond();
      }
      return undefined;
    });
    await waitFor(() => expect(screen.getByTestId('operations-calls-drawer-toggle').textContent).toContain('1 hazır'));
    fireEvent.click(screen.getByTestId('operations-calls-drawer-toggle'));
    fireEvent.click(await screen.findByRole('button', { name: /Hazır Ürünler/ }));
    await screen.findByTestId('ready-item-card-item-1');
    return calls;
  }

  it('marks a ready item as served and removes it from the list', async () => {
    const calls = await openReadyTab('Waiter', () => json({}));
    fireEvent.click(screen.getByRole('button', { name: 'Servis Edildi' }));
    await waitFor(() => expect(screen.queryByTestId('ready-item-card-item-1')).toBeNull());
    expect(findCall(calls, 'POST', '/sessions/sess-1/orders/order-1/items/item-1/serve')).toBeDefined();
  });

  it('refreshes the list with an explanation when the item was recalled meanwhile', async () => {
    await openReadyTab('Waiter', () => problem(409, 'recalled'));
    fireEvent.click(screen.getByRole('button', { name: 'Servis Edildi' }));
    expect(await screen.findByText(/Ürün artık servise hazır değil/)).toBeDefined();
    await waitFor(() => expect(screen.queryByTestId('ready-item-card-item-1')).toBeNull());
  });

  it('does not offer delivery to roles without the serve permission', async () => {
    await openReadyTab('Cashier', () => json({}));
    expect(screen.queryByRole('button', { name: 'Servis Edildi' })).toBeNull();
  });
});
