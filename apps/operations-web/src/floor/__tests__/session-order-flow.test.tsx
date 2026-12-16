import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup, within } from '@testing-library/react';
import { SessionDetailDrawer } from '../SessionDetailDrawer';
import { OperationsFloorContainer } from '../OperationsFloorContainer';
import {
  findCall,
  installFetchMock,
  json,
  makeOrder,
  makeSession,
  makeTable,
  problem,
  type RouteHandler,
} from './floorTestHarness';

const BRANCH = 'branch-1';

const plainItem = (id: string, name: string, shortDescription: string, isAvailable = true) => ({
  id,
  name,
  slug: id,
  shortDescription,
  fullDescription: null,
  imageUrl: null,
  basePriceMinorUnits: 12000,
  sortOrder: 1,
  spicyLevel: 0,
  dietaryTags: [],
  allergenTags: [],
  isAvailable,
  expectedAvailableAtUtc: null,
  variants: [],
  modifierGroups: [],
});

const runtimeMenu = {
  branchId: BRANCH,
  currency: 'TRY',
  pricesIncludeTax: true,
  defaultTaxRateBps: 1000,
  isServiceChargeEnabled: false,
  serviceChargeRateBps: 0,
  pricingPolicyFingerprint: 'policy-fp-v1',
  menus: [
    {
      id: 'menu-1',
      name: 'Ana Menü',
      slug: 'ana-menu',
      description: null,
      sortOrder: 1,
      categories: [
        { id: 'cat-food', name: 'Yemekler', slug: 'yemekler', description: null, sortOrder: 1, items: [plainItem('lahmacun', 'Lahmacun', 'İnce hamur')] },
        { id: 'cat-drink', name: 'İçecekler', slug: 'icecekler', description: null, sortOrder: 2, items: [plainItem('salgam', 'Şalgam', 'Acılı')] },
      ],
    },
  ],
};

function renderActiveDrawer(extra: RouteHandler, orders: () => unknown[] = () => []) {
  const calls = installFetchMock((call) => {
    const override = extra(call);
    if (override) return override;
    if (call.method !== 'GET') return undefined;
    if (call.url.includes('/runtime-menu')) return json(runtimeMenu);
    if (call.url.includes('/service-requests')) return json([]);
    if (call.url.endsWith('/orders')) return json(orders());
    if (call.url.includes('/sessions/')) return json(makeSession());
    return undefined;
  });
  const onRefreshFloor = vi.fn().mockResolvedValue(undefined);
  render(
    <SessionDetailDrawer
      isOpen
      onClose={vi.fn()}
      branchId={BRANCH}
      tableFloorDto={makeTable({ activeSession: makeSession() })}
      onRefreshFloor={onRefreshFloor}
      onOpenMovementModal={vi.fn()}
    />
  );
  return { calls, onRefreshFloor };
}

describe('WAIT-04 staff order entry from the session detail', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    window.localStorage.clear();
    window.sessionStorage.clear();
  });

  afterEach(() => {
    cleanup();
  });

  it('filters the menu by search and category, then submits an order and reloads the session', async () => {
    let submitted: unknown[] = [];
    const { calls, onRefreshFloor } = renderActiveDrawer(
      (call) => {
        if (call.method === 'POST' && call.url.endsWith('/sessions/sess-1/orders')) {
          submitted = [makeOrder()];
          return json(makeOrder(), 201);
        }
        return undefined;
      },
      () => submitted
    );

    fireEvent.click(await screen.findByRole('button', { name: /Yeni Sipariş Gir/ }));
    const orderDrawer = await screen.findByRole('dialog', { name: /Hızlı Sipariş/ });
    const menu = within(orderDrawer);
    expect(await menu.findByRole('button', { name: /Lahmacun/ })).toBeDefined();
    expect(menu.getByRole('button', { name: /Şalgam/ })).toBeDefined();

    // Arama yalnızca eşleşen ürünü bırakır; eşleşme yoksa ızgara boşalır.
    const search = menu.getByPlaceholderText('Ürün adı veya açıklama ile ara...');
    fireEvent.change(search, { target: { value: 'acılı' } });
    expect(menu.queryByRole('button', { name: /Lahmacun/ })).toBeNull();
    expect(menu.getByRole('button', { name: /Şalgam/ })).toBeDefined();
    fireEvent.change(search, { target: { value: 'olmayan-urun' } });
    expect(menu.queryByRole('button', { name: /Şalgam/ })).toBeNull();
    fireEvent.change(search, { target: { value: '' } });

    // Kategori sekmesi ve "Tüm Ürünler".
    fireEvent.click(menu.getByRole('button', { name: 'İçecekler' }));
    expect(menu.queryByRole('button', { name: /Lahmacun/ })).toBeNull();
    fireEvent.click(menu.getByRole('button', { name: 'Tüm Ürünler' }));

    fireEvent.click(menu.getByRole('button', { name: /Lahmacun/ }));
    const customizer = await screen.findByRole('dialog', { name: 'Lahmacun' });
    fireEvent.click(within(customizer).getByRole('button', { name: 'Adet Artır' }));
    fireEvent.click(within(customizer).getByRole('button', { name: 'Adet Artır' }));
    fireEvent.click(within(customizer).getByRole('button', { name: 'Adet Azalt' }));
    fireEvent.click(within(customizer).getByRole('button', { name: /Sepete Ekle/ }));

    fireEvent.click(await menu.findByRole('button', { name: /Siparişi Onayla ve Gönder \(₺240\.00\)/ }));

    await screen.findByText('Tur #1');
    const orderCall = findCall(calls, 'POST', '/sessions/sess-1/orders');
    expect(orderCall?.headers['idempotency-key']).toBeTruthy();
    expect(orderCall?.body).toMatchObject({ items: [{ menuItemId: 'lahmacun', quantity: 2 }] });
    expect(onRefreshFloor).toHaveBeenCalledTimes(1);
  });

  it('shows a retryable error when the menu cannot be loaded', async () => {
    let fail = true;
    renderActiveDrawer((call) => {
      if (call.url.includes('/runtime-menu') && fail) return problem(503, 'Menü servisi geçici olarak kullanılamıyor.');
      return undefined;
    });

    fireEvent.click(await screen.findByRole('button', { name: /Yeni Sipariş Gir/ }));
    const orderDrawer = await screen.findByRole('dialog', { name: /Hızlı Sipariş/ });
    const retry = await within(orderDrawer).findByRole('button', { name: 'Tekrar Dene' });

    fail = false;
    fireEvent.click(retry);
    expect(await within(orderDrawer).findByRole('button', { name: /Lahmacun/ })).toBeDefined();
  });

  it('cancels a pre-prep item with a custom reason and reloads the session', async () => {
    let orders = [makeOrder()];
    const { calls, onRefreshFloor } = renderActiveDrawer(
      (call) => {
        if (call.method === 'POST' && call.url.endsWith('/items/item-1/cancel')) {
          orders = [];
          return json(makeOrder({ status: 'Cancelled' }));
        }
        return undefined;
      },
      () => orders
    );

    fireEvent.click(await screen.findByRole('button', { name: 'Adana Kebap İptal Et' }));
    const modal = await screen.findByRole('dialog', { name: 'Kalem İptali (Hazırlık Öncesi)' });

    // Özel gerekçe seçilip boş bırakılırsa istek gönderilmez.
    fireEvent.change(within(modal).getByLabelText('İptal Gerekçesi:'), { target: { value: 'other' } });
    fireEvent.click(within(modal).getByRole('button', { name: 'Kalemi İptal Et' }));
    expect(findCall(calls, 'POST', '/cancel')).toBeUndefined();
    expect(within(modal).getByText('Lütfen bir iptal gerekçesi belirtin.')).toBeDefined();

    fireEvent.change(within(modal).getByPlaceholderText('Özel gerekçe giriniz...'), { target: { value: 'Yanlış masa' } });
    fireEvent.click(within(modal).getByRole('button', { name: 'Kalemi İptal Et' }));

    await waitFor(() => expect(screen.queryByText('Tur #1')).toBeNull());
    const cancelCall = findCall(calls, 'POST', '/orders/order-1/items/item-1/cancel');
    expect(cancelCall?.headers['if-match']).toBe('"order-token-1"');
    expect(cancelCall?.body).toMatchObject({ reason: 'Yanlış masa', concurrencyToken: 'order-token-1' });
    // Hazırlık öncesi iptalde yönetici kimliği veya PIN gönderilmez.
    expect(cancelCall?.body).not.toHaveProperty('supervisorPin');
    expect(onRefreshFloor).toHaveBeenCalledTimes(1);
  });
});

describe('WAIT-02 floor plan view modes and filters', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  it('filters by search and area, and opens a table from the interactive canvas view', async () => {
    const areas = [
      { id: 'area-1', branchId: BRANCH, name: 'Bahçe', sortOrder: 1, isActive: true },
      { id: 'area-2', branchId: BRANCH, name: 'Teras', sortOrder: 2, isActive: true },
    ];
    const seated = makeTable({ activeSession: makeSession(), derivedStatus: 'Seated' });
    const terrace = makeTable({ id: 'table-9', tableNumber: 'T-9', name: 'Teras Masa 9', derivedStatus: 'Available' });
    (terrace.table as { diningAreaId: string }).diningAreaId = 'area-2';

    installFetchMock((call) => {
      if (call.method !== 'GET') return undefined;
      if (call.url.endsWith('/status')) return json({ branchId: BRANCH, tables: [seated, terrace] });
      if (call.url.includes('/dining-areas')) return json(areas);
      if (call.url.includes('/service-requests') || call.url.endsWith('/orders')) return json([]);
      if (call.url.includes('/sessions/')) return json(makeSession());
      return undefined;
    });

    render(<OperationsFloorContainer branchId={BRANCH} />);
    await screen.findByRole('button', { name: /^B-1 - / });

    const search = screen.getByLabelText('Masa arama');
    fireEvent.change(search, { target: { value: 'teras' } });
    expect(screen.queryByRole('button', { name: /^B-1 - / })).toBeNull();
    expect(screen.getByRole('button', { name: /^T-9 - / })).toBeDefined();

    fireEvent.change(search, { target: { value: 'bulunmayan' } });
    expect(screen.getByText('Eşleşen Masa Bulunamadı')).toBeDefined();
    fireEvent.change(search, { target: { value: '' } });

    fireEvent.change(screen.getByLabelText('Yemek Alanı Filtresi'), { target: { value: 'area-2' } });
    expect(screen.queryByRole('button', { name: /^B-1 - / })).toBeNull();
    fireEvent.change(screen.getByLabelText('Yemek Alanı Filtresi'), { target: { value: 'all' } });

    fireEvent.click(screen.getByRole('button', { name: 'Kat Planı Görünümü' }));
    expect(screen.getByLabelText('Etkileşimli Kroki Kat Planı')).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'B-1 - Oturuldu' }));
    expect(await screen.findByRole('dialog', { name: 'B-1 - Bahçe Masa 1' })).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: 'Izgara Görünümü' }));
    expect(screen.getByLabelText('Masa Listesi')).toBeDefined();
  });
});
