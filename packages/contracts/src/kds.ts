export type KdsQueue = 'Kitchen' | 'Bar';
export type KdsBoardView = 'Active' | 'Completed';
export type StationTicketStatus = 'Queued' | 'Acknowledged' | 'Ready' | 'Completed' | 'Cancelled';

export interface KdsTicketModifierDto {
  groupName: string;
  optionName: string;
}

/** Hazırlık kalemi. Fiyat bilgisi bilerek taşınmaz. */
export interface KdsTicketItemDto {
  id: string;
  menuItemId: string;
  itemName: string;
  variantName?: string | null;
  quantity: number;
  customerNote?: string | null;
  status: string;
  modifiers: KdsTicketModifierDto[];
}

export interface KdsTicketDto {
  id: string;
  orderId: string;
  tableId: string;
  tableNumber: string;
  roundNumber: number;
  orderSource: string;
  queue: KdsQueue;
  stationId?: string | null;
  stationName?: string | null;
  status: StationTicketStatus;
  recallCount: number;
  concurrencyToken: string;
  createdAtUtc: string;
  acknowledgedAtUtc?: string | null;
  readyAtUtc?: string | null;
  lastRecalledAtUtc?: string | null;
  items: KdsTicketItemDto[];
  /** Masadan sorumlu garsonun görünen adı; atanmamışsa veya adı girilmemişse boştur. */
  waiterName?: string | null;
}

/** `totalCount`, dönen fiş sayısından büyükse liste kısaltılmıştır. */
export interface KdsBoardDto {
  queue: KdsQueue;
  serverTimeUtc: string;
  totalCount: number;
  tickets: KdsTicketDto[];
}

/** `concurrencyToken`, quick-86 ve restock uçlarının beklediği geçerli belirteçtir. */
export interface KdsStockItemDto {
  menuId: string;
  menuItemId: string;
  itemName: string;
  categoryName: string;
  isAvailable: boolean;
  concurrencyToken: string;
}

export interface KdsTicketActionRequest {
  itemId?: string | null;
  concurrencyToken?: string | null;
}
