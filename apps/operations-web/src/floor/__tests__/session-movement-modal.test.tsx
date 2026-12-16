import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import type { TableFloorStatusDto } from '@restaurant-order/contracts';
import { SessionMovementModal } from '../SessionMovementModal';
import {
  findCall,
  installFetchMock,
  json,
  makeSession,
  makeTable,
  problem,
  type RouteHandler,
} from './floorTestHarness';

const source = makeTable({ activeSession: makeSession(), derivedStatus: 'Seated' });
const freeTable = makeTable({ id: 'table-2', tableNumber: 'B-2', name: 'Bahçe Masa 2', derivedStatus: 'Available' });
const occupiedTable = makeTable({
  id: 'table-3',
  tableNumber: 'B-3',
  name: 'Bahçe Masa 3',
  derivedStatus: 'OrderPending',
  activeSession: makeSession({ id: 'sess-3', tableId: 'table-3', concurrencyToken: 'sess-token-3' }),
});
const billRequestedTable = makeTable({
  id: 'table-4',
  tableNumber: 'B-4',
  name: 'Bahçe Masa 4',
  derivedStatus: 'BillRequested',
  activeSession: makeSession({ id: 'sess-4', tableId: 'table-4', status: 'BillRequested' }),
});
const inactiveTable = makeTable({ id: 'table-5', tableNumber: 'B-5', name: 'Kapalı Masa', isActive: false, derivedStatus: 'Inactive' });

function renderModal(
  handler: RouteHandler,
  allTables: TableFloorStatusDto[] = [source, freeTable, occupiedTable, billRequestedTable, inactiveTable],
  sourceTable: TableFloorStatusDto | null = source
) {
  const calls = installFetchMock(handler);
  const onClose = vi.fn();
  const onSuccess = vi.fn().mockResolvedValue(undefined);
  render(
    <SessionMovementModal
      isOpen
      onClose={onClose}
      branchId="branch-1"
      sourceTable={sourceTable}
      allTables={allTables}
      onSuccess={onSuccess}
    />
  );
  return { calls, onClose, onSuccess };
}

const optionValues = (select: HTMLElement) =>
  Array.from((select as HTMLSelectElement).options).map((o) => o.value);

describe('WAIT-05 SessionMovementModal', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  it('renders nothing without a source table that has an active session', () => {
    renderModal(() => undefined, [source], null);
    expect(screen.queryByRole('dialog')).toBeNull();

    cleanup();
    vi.restoreAllMocks();
    renderModal(() => undefined, [freeTable], freeTable);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('offers only free active tables for transfer and submits with concurrency and idempotency headers', async () => {
    const { calls, onClose, onSuccess } = renderModal((call) =>
      call.method === 'POST' ? json(makeSession({ tableId: 'table-2' })) : undefined
    );

    expect(screen.getByText('Kaynak Masa: B-1 - Bahçe Masa 1')).toBeDefined();
    const select = screen.getByLabelText('Hedef Boş Masa:');
    expect(optionValues(select)).toEqual(['', 'table-2']);

    const confirm = screen.getByRole('button', { name: 'Taşımayı Tamamla' }) as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);

    fireEvent.change(select, { target: { value: 'table-2' } });
    expect(confirm.disabled).toBe(false);
    fireEvent.click(confirm);

    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    const transfer = findCall(calls, 'POST', '/sessions/sess-1/transfer');
    expect(transfer?.headers['if-match']).toBe('"sess-token-1"');
    expect(transfer?.headers['idempotency-key']).toMatch(/^trans-sess-1-/);
    expect(transfer?.body).toMatchObject({ targetTableId: 'table-2', concurrencyToken: 'sess-token-1' });
    expect(onSuccess).toHaveBeenCalledTimes(1);
  });

  it('requires explicit confirmation before merging into another active session', async () => {
    const { calls, onClose, onSuccess } = renderModal((call) =>
      call.method === 'POST' ? json(makeSession({ status: 'Closed' })) : undefined
    );

    fireEvent.click(screen.getByRole('button', { name: /Masaları Birleştir/ }));
    const select = screen.getByLabelText('Birleştirilecek Hedef Masa:');
    // Boş, hesap istenmiş ve kullanım dışı masalar birleştirme hedefi olamaz.
    expect(optionValues(select)).toEqual(['', 'table-3']);

    const confirm = screen.getByRole('button', { name: 'Birleştirmeyi Onayla' }) as HTMLButtonElement;
    fireEvent.change(select, { target: { value: 'table-3' } });
    expect(confirm.disabled).toBe(true);

    fireEvent.click(screen.getByRole('checkbox'));
    expect(confirm.disabled).toBe(false);
    fireEvent.click(confirm);

    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    const merge = findCall(calls, 'POST', '/sessions/sess-1/merge');
    expect(merge?.headers['if-match']).toBe('"sess-token-1"');
    expect(merge?.body).toMatchObject({
      targetSessionId: 'sess-3',
      sourceConcurrencyToken: 'sess-token-1',
      targetConcurrencyToken: 'sess-token-3',
    });
    expect(onSuccess).toHaveBeenCalledTimes(1);
  });

  it('resets the selection and confirmation when the movement type changes', () => {
    renderModal(() => undefined);

    fireEvent.change(screen.getByLabelText('Hedef Boş Masa:'), { target: { value: 'table-2' } });
    fireEvent.click(screen.getByRole('button', { name: /Masaları Birleştir/ }));
    expect((screen.getByLabelText('Birleştirilecek Hedef Masa:') as HTMLSelectElement).value).toBe('');

    fireEvent.change(screen.getByLabelText('Birleştirilecek Hedef Masa:'), { target: { value: 'table-3' } });
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: /Masayı Taşı/ }));
    expect((screen.getByLabelText('Hedef Boş Masa:') as HTMLSelectElement).value).toBe('');
    expect(screen.queryByRole('checkbox')).toBeNull();
  });

  it('explains when no target table is available for either movement type', () => {
    renderModal(() => undefined, [source]);
    expect(screen.getByText('Şubede transfer edilebilecek boş masa bulunmuyor.')).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: /Masaları Birleştir/ }));
    expect(screen.getByText('Şubede birleştirilebilecek aktif oturumlu masa bulunmuyor.')).toBeDefined();
  });

  it('keeps the modal open and never overwrites silently on a concurrency conflict', async () => {
    const { onClose, onSuccess } = renderModal((call) =>
      call.method === 'POST' ? problem(409, 'Stale token') : undefined
    );

    fireEvent.change(screen.getByLabelText('Hedef Boş Masa:'), { target: { value: 'table-2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Taşımayı Tamamla' }));

    expect((await screen.findByRole('alert')).textContent).toContain('Eşzamanlı işlem çakışması tespit edildi.');
    expect(onClose).not.toHaveBeenCalled();
    expect(onSuccess).not.toHaveBeenCalled();

    // Yeni bir seçim önceki hata mesajını temizler.
    fireEvent.change(screen.getByLabelText('Hedef Boş Masa:'), { target: { value: '' } });
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('shows the server message for rejected requests and a generic message for network failures', async () => {
    let mode: 'forbidden' | 'network' = 'forbidden';
    renderModal((call) => {
      if (call.method !== 'POST') return undefined;
      if (mode === 'network') throw new TypeError('network down');
      return problem(403, 'Masa taşıma yetkiniz yok.');
    });

    fireEvent.change(screen.getByLabelText('Hedef Boş Masa:'), { target: { value: 'table-2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Taşımayı Tamamla' }));
    expect((await screen.findByRole('alert')).textContent).toContain('Masa taşıma yetkiniz yok.');

    mode = 'network';
    fireEvent.click(screen.getByRole('button', { name: 'Taşımayı Tamamla' }));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('Beklenmeyen bir hata oluştu.'));
  });

  it('rejects a merge when the selected target no longer has an active session', async () => {
    const staleTarget = makeTable({
      id: 'table-3',
      tableNumber: 'B-3',
      name: 'Bahçe Masa 3',
      derivedStatus: 'OrderPending',
      activeSession: makeSession({ id: 'sess-3', tableId: 'table-3' }),
    });
    const calls = installFetchMock(() => undefined);
    const onClose = vi.fn();
    const { rerender } = render(
      <SessionMovementModal isOpen onClose={onClose} branchId="branch-1" sourceTable={source} allTables={[source, staleTarget]} onSuccess={vi.fn()} />
    );

    fireEvent.click(screen.getByRole('button', { name: /Masaları Birleştir/ }));
    fireEvent.change(screen.getByLabelText('Birleştirilecek Hedef Masa:'), { target: { value: 'table-3' } });
    fireEvent.click(screen.getByRole('checkbox'));

    // Kat planı yenilendi: hedef masanın oturumu bu arada kapandı.
    const closedTarget = makeTable({ id: 'table-3', tableNumber: 'B-3', name: 'Bahçe Masa 3', derivedStatus: 'OrderPending' });
    rerender(
      <SessionMovementModal isOpen onClose={onClose} branchId="branch-1" sourceTable={source} allTables={[source, closedTarget]} onSuccess={vi.fn()} />
    );

    fireEvent.click(screen.getByRole('button', { name: 'Birleştirmeyi Onayla' }));
    expect((await screen.findByRole('alert')).textContent).toContain('Hedef masada geçerli bir aktif oturum bulunamadı.');
    expect(findCall(calls, 'POST', '/merge')).toBeUndefined();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('closes without side effects when cancelled', () => {
    const { calls, onClose } = renderModal(() => undefined);
    fireEvent.click(screen.getByRole('button', { name: 'İptal' }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(calls.filter((c) => c.method === 'POST')).toHaveLength(0);
  });
});
