import {
  fetchWithCsrf,
  KdsBoardDto,
  KdsBoardView,
  KdsQueue,
  KdsStockItemDto,
  KdsTicketDto,
} from '@restaurant-order/contracts';
import { handleResponse } from '../floor/api';

export type KdsTicketAction = 'acknowledge' | 'ready' | 'recall';

const base = (branchId: string) => `/api/v1/kds/branches/${branchId}`;

export async function fetchKdsBoard(
  branchId: string,
  queue: KdsQueue,
  view: KdsBoardView,
  signal?: AbortSignal
): Promise<KdsBoardDto> {
  return handleResponse(await fetchWithCsrf(`${base(branchId)}/tickets?queue=${queue}&view=${view}`, { signal }));
}

export async function sendTicketAction(
  branchId: string,
  ticket: KdsTicketDto,
  action: KdsTicketAction,
  itemId?: string
): Promise<KdsTicketDto> {
  return handleResponse(
    await fetchWithCsrf(`${base(branchId)}/tickets/${ticket.id}/${action}`, {
      method: 'POST',
      headers: { 'If-Match': `"${ticket.concurrencyToken}"` },
      body: JSON.stringify({ itemId: itemId ?? null }),
    })
  );
}

export async function fetchStockItems(
  branchId: string,
  queue: KdsQueue,
  signal?: AbortSignal
): Promise<KdsStockItemDto[]> {
  return handleResponse(await fetchWithCsrf(`${base(branchId)}/stock-items?queue=${queue}`, { signal }));
}

/** Ürünü tek dokunuşla tükendi (86) veya yeniden satışta olarak işaretler. */
export async function toggleStock(branchId: string, item: KdsStockItemDto): Promise<void> {
  const action = item.isAvailable ? 'quick-86' : 'restock';
  await handleResponse(
    await fetchWithCsrf(
      `/api/v1/catalog/branches/${branchId}/menus/${item.menuId}/items/${item.menuItemId}/${action}`,
      {
        method: 'POST',
        headers: { 'If-Match': `"${item.concurrencyToken}"` },
        body: JSON.stringify(item.isAvailable ? { reasonCode: 'SoldOut' } : {}),
      }
    )
  );
}
