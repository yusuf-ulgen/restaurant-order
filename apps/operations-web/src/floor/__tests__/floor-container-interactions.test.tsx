import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { OperationsFloorContainer } from '../OperationsFloorContainer';
import {
  calculateSeatedDurationMinutes,
  formatMoneyMinorUnits,
  resolveTableOperationalStatus,
} from '../types';
import { installFetchMock, json, makeSession, makeTable, problem, type RouteHandler } from './floorTestHarness';

const areas = [{ id: 'area-1', branchId: 'branch-1', name: 'Bahçe', sortOrder: 1, isActive: true }];
const seated = makeTable({ activeSession: makeSession(), derivedStatus: 'Seated' });
const free = makeTable({ id: 'table-2', tableNumber: 'B-2', name: 'Bahçe Masa 2', derivedStatus: 'Available' });

/** Kat planı ve alan uçlarını besler; `status` işleyicisi her çağrıda yeniden değerlendirilir. */
function floorRoutes(status: () => Response): RouteHandler {
  return (call) => {
    if (call.method !== 'GET') return undefined;
    if (call.url.endsWith('/status')) return status();
    if (call.url.includes('/dining-areas')) return json(areas);
    if (call.url.includes('/service-requests') || call.url.endsWith('/orders')) return json([]);
    if (call.url.includes('/sessions/')) return json(makeSession());
    return undefined;
  };
}

describe('WAIT-02 OperationsFloorContainer interactions', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  it('shows an error state with retry when the first load fails and recovers on retry', async () => {
    let fail = true;
    installFetchMock(
      floorRoutes(() => (fail ? problem(500, 'Kat planı servisi yanıt vermiyor.') : json({ branchId: 'branch-1', tables: [seated] })))
    );

    render(<OperationsFloorContainer branchId="branch-1" />);

    expect(await screen.findByText('Kat Planı Yüklenemedi')).toBeDefined();
    expect(screen.getByText('Kat planı servisi yanıt vermiyor.')).toBeDefined();

    fail = false;
    fireEvent.click(screen.getByRole('button', { name: 'Tekrar Dene' }));
    expect(await screen.findByRole('button', { name: /^B-1 - / })).toBeDefined();
    expect(screen.queryByText('Kat Planı Yüklenemedi')).toBeNull();
  });

  it('uses a generic error message when the failure carries no API detail', async () => {
    installFetchMock(() => {
      throw new TypeError('network down');
    });

    render(<OperationsFloorContainer branchId="branch-1" />);
    expect(await screen.findByText('Kat planı verileri alınamadı.')).toBeDefined();
  });

  it('shows an empty state with refresh when the branch has no tables', async () => {
    let tables: unknown[] = [];
    installFetchMock(floorRoutes(() => json({ branchId: 'branch-1', tables })));

    render(<OperationsFloorContainer branchId="branch-1" />);
    expect(await screen.findByText('Tanımlı Masa Bulunamadı')).toBeDefined();

    tables = [free];
    fireEvent.click(screen.getByRole('button', { name: 'Yenile' }));
    expect(await screen.findByRole('button', { name: /^B-2 - / })).toBeDefined();
  });

  it('keeps the last snapshot and flags it as stale when a background refresh fails', async () => {
    let fail = false;
    let refreshFloor: (() => Promise<void>) | undefined;
    installFetchMock(floorRoutes(() => (fail ? problem(503, 'Geçici hata') : json({ branchId: 'branch-1', tables: [seated, free] }))));

    render(
      <OperationsFloorContainer
        branchId="branch-1"
        onRegisterRefreshFloor={(fn) => {
          refreshFloor = fn;
        }}
      />
    );
    await screen.findByRole('button', { name: /^B-1 - / });

    fail = true;
    await refreshFloor!();

    // Masalar sahte olarak boşaltılmaz; bayat veri uyarısı gösterilir.
    expect(await screen.findByText(/Ekrandaki masa verileri güncel olmayabilir/)).toBeDefined();
    expect(screen.getByRole('button', { name: /^B-1 - / })).toBeDefined();
    expect(screen.getByRole('button', { name: /^B-2 - / })).toBeDefined();

    fail = false;
    fireEvent.click(screen.getByRole('button', { name: 'Yenile' }));
    await waitFor(() => expect(screen.queryByText(/Ekrandaki masa verileri güncel olmayabilir/)).toBeNull());
  });

  it('summarises pending calls and ready items and opens the calls drawer on demand', async () => {
    const onOpenCallsModal = vi.fn();
    installFetchMock(floorRoutes(() => json({ branchId: 'branch-1', tables: [seated] })));

    const { rerender } = render(
      <OperationsFloorContainer branchId="branch-1" terminalName="Garson POS" liveEventCount={2} readyItemsCount={1} onOpenCallsModal={onOpenCallsModal} />
    );

    expect(await screen.findByText(/Garson POS: Bekleyen 2 servis çağrısı ve 1 hazır ürün servise hazır!/)).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Görüntüle' }));
    expect(onOpenCallsModal).toHaveBeenCalledTimes(1);

    rerender(<OperationsFloorContainer branchId="branch-1" liveEventCount={3} readyItemsCount={0} onOpenCallsModal={onOpenCallsModal} />);
    expect(await screen.findByText(/Bekleyen 3 servis çağrısı!/)).toBeDefined();

    rerender(<OperationsFloorContainer branchId="branch-1" liveEventCount={0} readyItemsCount={0} onOpenCallsModal={onOpenCallsModal} />);
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Görüntüle' })).toBeNull());
  });

  it('focuses the requested table, opens its detail drawer and clears the focus request', async () => {
    const onClearFocusedTable = vi.fn();
    installFetchMock(floorRoutes(() => json({ branchId: 'branch-1', tables: [seated, free] })));

    const { rerender } = render(
      <OperationsFloorContainer branchId="branch-1" focusedTableId="missing-table" onClearFocusedTable={onClearFocusedTable} />
    );
    await screen.findByRole('button', { name: /^B-1 - / });
    // Bilinmeyen masa için çekmece açılmaz ve odak isteği bekletilir.
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(onClearFocusedTable).not.toHaveBeenCalled();

    rerender(<OperationsFloorContainer branchId="branch-1" focusedTableId="table-1" onClearFocusedTable={onClearFocusedTable} />);
    expect(await screen.findByRole('dialog', { name: 'B-1 - Bahçe Masa 1' })).toBeDefined();
    expect(onClearFocusedTable).toHaveBeenCalledTimes(1);
  });

  it('opens the movement modal from the session drawer and closes both independently', async () => {
    installFetchMock(floorRoutes(() => json({ branchId: 'branch-1', tables: [seated, free] })));

    render(<OperationsFloorContainer branchId="branch-1" />);
    fireEvent.click(await screen.findByRole('button', { name: /^B-1 - / }));

    const drawer = await screen.findByRole('dialog', { name: 'B-1 - Bahçe Masa 1' });
    fireEvent.click(await screen.findByRole('button', { name: /Taşı \/ Birleştir/ }));

    const modal = await screen.findByRole('dialog', { name: 'Masa Taşıma / Birleştirme' });
    expect(modal.textContent).toContain('Kaynak Masa: B-1 - Bahçe Masa 1');
    fireEvent.click(screen.getByRole('button', { name: 'İptal' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Masa Taşıma / Birleştirme' })).toBeNull());

    fireEvent.click(drawer.querySelector('button[aria-label="Kapat"]')!);
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'B-1 - Bahçe Masa 1' })).toBeNull());
  });

  it('does not load anything without a branch scope', async () => {
    const calls = installFetchMock(() => undefined);
    render(<OperationsFloorContainer branchId="" />);
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(calls).toHaveLength(0);
  });
});

describe('WAIT-02 table status and formatting helpers', () => {
  it('prefers the server-derived status and falls back to local derivation for unknown values', () => {
    expect(resolveTableOperationalStatus(makeTable({ derivedStatus: 'ReadyToServe' }))).toBe('ReadyToServe');
    expect(resolveTableOperationalStatus(makeTable({ derivedStatus: 'NotARealStatus', isActive: false }))).toBe('Inactive');
    expect(resolveTableOperationalStatus(makeTable({}))).toBe('Available');
    expect(
      resolveTableOperationalStatus(makeTable({ activeSession: makeSession({ status: 'BillRequested' }), readyItemsCount: 3 }))
    ).toBe('BillRequested');
    expect(resolveTableOperationalStatus(makeTable({ activeSession: makeSession(), readyItemsCount: 1, activeOrdersCount: 2 }))).toBe('ReadyToServe');
    expect(resolveTableOperationalStatus(makeTable({ activeSession: makeSession(), activeOrdersCount: 2 }))).toBe('OrderPending');
    expect(resolveTableOperationalStatus(makeTable({ activeSession: makeSession() }))).toBe('Seated');
  });

  it('formats minor units as currency and never reports a negative seated duration', () => {
    expect(formatMoneyMinorUnits(null)).toBe('0,00 ₺');
    expect(formatMoneyMinorUnits(undefined)).toBe('0,00 ₺');
    expect(formatMoneyMinorUnits(28750)).toContain('287,50');
    expect(formatMoneyMinorUnits(1999, 'USD')).toContain('19,99');
    expect(formatMoneyMinorUnits(500, '')).toContain('5,00');

    expect(calculateSeatedDurationMinutes(null)).toBe(0);
    expect(calculateSeatedDurationMinutes(undefined)).toBe(0);
    expect(calculateSeatedDurationMinutes(new Date(Date.now() - 31 * 60000).toISOString())).toBe(31);
    expect(calculateSeatedDurationMinutes(new Date(Date.now() + 5 * 60000).toISOString())).toBe(0);
  });
});
