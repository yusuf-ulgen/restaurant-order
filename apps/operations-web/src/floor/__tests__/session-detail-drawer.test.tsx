import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import type { DiningSessionStatus } from '@restaurant-order/contracts';
import { SessionDetailDrawer } from '../SessionDetailDrawer';
import {
  findCall,
  installFetchMock,
  json,
  makeOrder,
  makeServiceRequest,
  makeSession,
  makeTable,
  problem,
  type RouteHandler,
} from './floorTestHarness';

const BRANCH = 'branch-1';

function renderDrawer(tableOverrides: Parameters<typeof makeTable>[0], handler: RouteHandler) {
  const calls = installFetchMock(handler);
  const onClose = vi.fn();
  const onRefreshFloor = vi.fn().mockResolvedValue(undefined);
  const onOpenMovementModal = vi.fn();
  const tableFloorDto = makeTable(tableOverrides);

  render(
    <SessionDetailDrawer
      isOpen
      onClose={onClose}
      branchId={BRANCH}
      tableFloorDto={tableFloorDto}
      onRefreshFloor={onRefreshFloor}
      onOpenMovementModal={onOpenMovementModal}
    />
  );

  return { calls, onClose, onRefreshFloor, onOpenMovementModal, tableFloorDto };
}

/** Aktif oturumlu masa için oturum, sipariş ve çağrı okuma uçlarını besleyen varsayılan işleyici. */
function activeSessionRoutes(state: {
  session?: ReturnType<typeof makeSession>;
  orders?: unknown[];
  requests?: unknown[];
  extra?: RouteHandler;
}): RouteHandler {
  return (call) => {
    const override = state.extra?.(call);
    if (override) return override;
    if (call.method !== 'GET') return undefined;
    if (call.url.includes('/service-requests')) return json(state.requests ?? []);
    if (call.url.endsWith('/orders')) return json(state.orders ?? []);
    if (call.url.includes('/sessions/')) return json(state.session ?? makeSession());
    return undefined;
  };
}

describe('WAIT-03 SessionDetailDrawer', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  it('renders nothing when no table is selected', () => {
    installFetchMock(() => undefined);
    const { container } = render(
      <SessionDetailDrawer
        isOpen
        onClose={vi.fn()}
        branchId={BRANCH}
        tableFloorDto={null}
        onRefreshFloor={vi.fn()}
        onOpenMovementModal={vi.fn()}
      />
    );
    expect(container.querySelector('[role="dialog"]')).toBeNull();
  });

  it('opens a session with the entered guest count, refreshes the floor and closes', async () => {
    const { calls, onClose, onRefreshFloor } = renderDrawer({}, (call) => {
      if (call.method === 'GET' && call.url.includes('/service-requests')) return json([]);
      if (call.method === 'POST' && call.url.endsWith('/tables/table-1/sessions')) {
        return json(makeSession({ status: 'Open' }), 201);
      }
      return undefined;
    });

    expect(screen.getByText('Bu masada aktif bir oturum bulunmuyor.')).toBeDefined();

    const guestInput = screen.getByLabelText('Kişi Sayısı:') as HTMLInputElement;
    fireEvent.change(guestInput, { target: { value: '5' } });
    expect(guestInput.value).toBe('5');

    // Geçersiz giriş en az 1 kişiye sabitlenir.
    fireEvent.change(guestInput, { target: { value: 'abc' } });
    expect(guestInput.value).toBe('1');
    fireEvent.change(guestInput, { target: { value: '3' } });

    fireEvent.click(screen.getByRole('button', { name: 'Oturumu Aç' }));

    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    const openCall = findCall(calls, 'POST', '/tables/table-1/sessions');
    expect(openCall?.body).toEqual({ guestCount: 3 });
    expect(openCall?.headers['idempotency-key']).toMatch(/^open-sess-table-1-/);
    expect(onRefreshFloor).toHaveBeenCalledTimes(1);
  });

  it('keeps the drawer open and shows the server message when opening a session conflicts', async () => {
    const { onClose, onRefreshFloor } = renderDrawer({}, (call) => {
      if (call.method === 'POST') return problem(409, 'Masada zaten açık bir oturum var.');
      return json([]);
    });

    fireEvent.click(screen.getByRole('button', { name: 'Oturumu Aç' }));

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Masada zaten açık bir oturum var.');
    expect(onClose).not.toHaveBeenCalled();
    expect(onRefreshFloor).not.toHaveBeenCalled();
  });

  it('falls back to a generic message when opening a session fails without an API response', async () => {
    renderDrawer({}, (call) => {
      if (call.method === 'POST') throw new TypeError('network down');
      return json([]);
    });

    fireEvent.click(screen.getByRole('button', { name: 'Oturumu Aç' }));
    expect((await screen.findByRole('alert')).textContent).toContain('Oturum açılamadı.');
  });

  it('activates an Open session with its concurrency token and reloads the detail', async () => {
    let status: DiningSessionStatus = 'Open';
    const openSession = makeSession({ status: 'Open' });
    const { calls, onRefreshFloor } = renderDrawer(
      { activeSession: openSession },
      activeSessionRoutes({
        extra: (call) => {
          if (call.method === 'POST' && call.url.endsWith('/activate')) {
            status = 'Active';
            return json(makeSession({ status: 'Active', concurrencyToken: 'sess-token-2' }));
          }
          if (call.method === 'GET' && /\/sessions\/sess-1$/.test(call.url)) {
            return json(makeSession({ status, concurrencyToken: status === 'Open' ? 'sess-token-1' : 'sess-token-2' }));
          }
          return undefined;
        },
      })
    );

    fireEvent.click(await screen.findByRole('button', { name: 'Oturumu Başlat / Aktifleştir' }));

    await screen.findByRole('button', { name: /Yeni Sipariş Gir/ });
    const activateCall = findCall(calls, 'POST', '/sessions/sess-1/activate');
    expect(activateCall?.headers['if-match']).toBe('"sess-token-1"');
    expect(activateCall?.body).toEqual({ concurrencyToken: 'sess-token-1' });
    expect(onRefreshFloor).toHaveBeenCalledTimes(1);
  });

  it('shows the generic activation error when the request fails unexpectedly', async () => {
    renderDrawer(
      { activeSession: makeSession({ status: 'Open' }) },
      activeSessionRoutes({
        session: makeSession({ status: 'Open' }),
        extra: (call) => {
          if (call.method === 'POST') throw new TypeError('network down');
          return undefined;
        },
      })
    );

    fireEvent.click(await screen.findByRole('button', { name: 'Oturumu Başlat / Aktifleştir' }));
    expect((await screen.findByRole('alert')).textContent).toContain('Oturum aktifleştirilemedi.');
  });

  it('acknowledges and completes service requests with the latest concurrency token', async () => {
    let requests = [makeServiceRequest()];
    const { calls, onRefreshFloor } = renderDrawer(
      { activeSession: makeSession() },
      activeSessionRoutes({
        orders: [makeOrder()],
        extra: (call) => {
          if (call.method === 'GET' && call.url.includes('/service-requests')) return json(requests);
          if (call.method === 'POST' && call.url.endsWith('/acknowledge')) {
            requests = [makeServiceRequest({ status: 'Acknowledged', concurrencyToken: 'sr-token-2' })];
            return json(requests[0]);
          }
          if (call.method === 'POST' && call.url.endsWith('/complete')) {
            requests = [];
            return json(makeServiceRequest({ status: 'Completed' }));
          }
          return undefined;
        },
      })
    );

    expect(await screen.findByText('"Peçete lütfen"')).toBeDefined();
    expect(screen.getByText('Durum: Open')).toBeDefined();
    expect(screen.getByText(/Oturma Süresi/).textContent).toContain('12 dk');

    fireEvent.click(screen.getByRole('button', { name: 'Kabul Et' }));
    await screen.findByText('Durum: Acknowledged');
    expect(findCall(calls, 'POST', '/service-requests/sr-1/acknowledge')?.headers['if-match']).toBe('"sr-token-1"');
    expect(screen.queryByRole('button', { name: 'Kabul Et' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Tamamla' }));
    await waitFor(() => expect(screen.queryByText('"Peçete lütfen"')).toBeNull());
    expect(findCall(calls, 'POST', '/service-requests/sr-1/complete')?.headers['if-match']).toBe('"sr-token-2"');
    expect(onRefreshFloor).toHaveBeenCalledTimes(2);
  });

  it('surfaces conflict and generic errors for service request actions', async () => {
    renderDrawer(
      { activeSession: makeSession() },
      activeSessionRoutes({
        requests: [makeServiceRequest()],
        extra: (call) => {
          if (call.method === 'POST' && call.url.endsWith('/acknowledge')) {
            return problem(409, 'Çağrı başka bir personel tarafından güncellendi.');
          }
          if (call.method === 'POST' && call.url.endsWith('/complete')) throw new TypeError('network down');
          return undefined;
        },
      })
    );

    fireEvent.click(await screen.findByRole('button', { name: 'Kabul Et' }));
    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toContain('Çağrı başka bir personel tarafından güncellendi.')
    );

    fireEvent.click(screen.getByRole('button', { name: 'Tamamla' }));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('Çağrı tamamlanamadı.'));
  });

  it('requests the bill, shows authoritative totals and opens the movement modal', async () => {
    let status: DiningSessionStatus = 'Active';
    const { calls, onOpenMovementModal, tableFloorDto } = renderDrawer(
      { activeSession: makeSession() },
      activeSessionRoutes({
        orders: [makeOrder()],
        extra: (call) => {
          if (call.method === 'POST' && call.url.endsWith('/request-bill')) {
            status = 'BillRequested';
            return json(makeSession({ status }));
          }
          if (call.method === 'GET' && /\/sessions\/sess-1$/.test(call.url)) return json(makeSession({ status }));
          return undefined;
        },
      })
    );

    // Sipariş turu, iptal edilmiş kalem ve toplamlar.
    expect(await screen.findByText('Tur #1')).toBeDefined();
    expect(screen.getByText(/1x Adana Kebap \(Bir Buçuk\)/)).toBeDefined();
    expect(screen.getByText('Servis Ücreti:')).toBeDefined();
    expect(screen.getByRole('button', { name: 'Adana Kebap İptal Et' })).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Ayran İptal Et' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /Taşı \/ Birleştir/ }));
    expect(onOpenMovementModal).toHaveBeenCalledWith(tableFloorDto);

    fireEvent.click(screen.getByRole('button', { name: /Hesap İste/ }));
    await waitFor(() => expect(screen.queryByRole('button', { name: /Hesap İste/ })).toBeNull());
    expect(findCall(calls, 'POST', '/sessions/sess-1/request-bill')?.headers['if-match']).toBe('"sess-token-1"');
    // Hesap istendikten sonra yeni sipariş ve taşıma aksiyonları kapanır.
    expect(screen.queryByRole('button', { name: /Yeni Sipariş Gir/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Taşı \/ Birleştir/ })).toBeNull();
  });

  it('shows the server message when requesting the bill is rejected', async () => {
    renderDrawer(
      { activeSession: makeSession() },
      activeSessionRoutes({
        extra: (call) => (call.method === 'POST' ? problem(403, 'Bu işlem için yetkiniz yok.') : undefined),
      })
    );

    fireEvent.click(await screen.findByRole('button', { name: /Hesap İste/ }));
    expect((await screen.findByRole('alert')).textContent).toContain('Bu işlem için yetkiniz yok.');
  });

  it('reports load failures instead of presenting an empty session as authoritative', async () => {
    renderDrawer({ activeSession: makeSession() }, (call) => {
      if (call.url.endsWith('/orders')) return problem(500, 'Siparişler okunamadı.');
      return json(makeSession());
    });
    expect((await screen.findByRole('alert')).textContent).toContain('Siparişler okunamadı.');

    cleanup();
    vi.restoreAllMocks();
    renderDrawer({ activeSession: makeSession() }, () => {
      throw new TypeError('network down');
    });
    expect((await screen.findByRole('alert')).textContent).toContain('Oturum bilgileri yüklenemedi.');
  });

  it('opens the staff order drawer and the pre-prep cancel modal from the session detail', async () => {
    renderDrawer(
      { activeSession: makeSession() },
      activeSessionRoutes({
        orders: [makeOrder()],
        extra: (call) => {
          if (call.url.includes('/runtime-menu')) {
            return json({
              branchId: BRANCH,
              currency: 'TRY',
              pricesIncludeTax: true,
              defaultTaxRateBps: 1000,
              isServiceChargeEnabled: false,
              serviceChargeRateBps: 0,
              pricingPolicyFingerprint: 'policy-fp-v1',
              menus: [],
            });
          }
          return undefined;
        },
      })
    );

    fireEvent.click(await screen.findByRole('button', { name: /Yeni Sipariş Gir/ }));
    const orderDrawer = await screen.findByRole('dialog', { name: /Hızlı Sipariş/ });
    expect(orderDrawer).toBeDefined();
    fireEvent.click(orderDrawer.querySelector('button[aria-label="Kapat"]')!);
    await waitFor(() => expect(screen.queryByRole('dialog', { name: /Hızlı Sipariş/ })).toBeNull());

    fireEvent.click(screen.getByRole('button', { name: 'Adana Kebap İptal Et' }));
    const cancelModal = await screen.findByRole('dialog', { name: 'Kalem İptali (Hazırlık Öncesi)' });
    expect(cancelModal.textContent).toContain('1x Adana Kebap');
    fireEvent.click(screen.getByRole('button', { name: 'Vazgeç' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Kalem İptali (Hazırlık Öncesi)' })).toBeNull());
  });
});
