import { TableFloorStatusDto } from '@restaurant-order/contracts';

export type TableOperationalStatus =
  | 'Available'
  | 'Seated'
  | 'OrderPending'
  | 'ReadyToServe'
  | 'BillRequested'
  | 'Inactive';

export interface TableStatusVisual {
  label: string;
  color: string;
  badgeVariant: 'success' | 'primary' | 'warning' | 'danger' | 'neutral';
  icon: string;
  description: string;
}

export const TABLE_STATUS_VISUALS: Record<TableOperationalStatus, TableStatusVisual> = {
  Available: {
    label: 'Boş',
    color: '#2f9e5b',
    badgeVariant: 'success',
    icon: '🟢',
    description: 'Masa müsait ve yeni oturum açılabilir',
  },
  Seated: {
    label: 'Oturuldu',
    color: '#2f80c2',
    badgeVariant: 'primary',
    icon: '👤',
    description: 'Müşteri masada, henüz sipariş verilmedi',
  },
  OrderPending: {
    label: 'Sipariş Hazırlanıyor',
    color: '#e8930c',
    badgeVariant: 'warning',
    icon: '⏳',
    description: 'Sipariş mutfakta veya barda hazırlanıyor',
  },
  ReadyToServe: {
    label: 'Servise Hazır',
    color: '#8b4bc9',
    badgeVariant: 'primary',
    icon: '🍽️',
    description: 'Hazırlanan ürünler masaya servis edilmeyi bekliyor',
  },
  BillRequested: {
    label: 'Hesap İstendi',
    color: '#d93a2b',
    badgeVariant: 'danger',
    icon: '🧾',
    description: 'Müşteri hesap istedi, ödeme veya kapanış bekleniyor',
  },
  Inactive: {
    label: 'Kullanım Dışı',
    color: '#9a9184',
    badgeVariant: 'neutral',
    icon: '⛔',
    description: 'Masa pasif veya servis dışı',
  },
};

export function resolveTableOperationalStatus(dto: TableFloorStatusDto): TableOperationalStatus {
  if (dto.derivedStatus && dto.derivedStatus in TABLE_STATUS_VISUALS) {
    return dto.derivedStatus as TableOperationalStatus;
  }

  if (!dto.table.isActive) {
    return 'Inactive';
  }

  if (!dto.activeSession) {
    return 'Available';
  }

  if (dto.activeSession.status === 'BillRequested') {
    return 'BillRequested';
  }

  if ((dto.readyItemsCount ?? 0) > 0) {
    return 'ReadyToServe';
  }

  if ((dto.activeOrdersCount ?? 0) > 0) {
    return 'OrderPending';
  }

  return 'Seated';
}

export function formatMoneyMinorUnits(minorUnits?: number | null, currency: string = 'TRY'): string {
  if (minorUnits == null) return '0,00 ₺';
  const major = minorUnits / 100;
  return new Intl.NumberFormat('tr-TR', {
    style: 'currency',
    currency: currency || 'TRY',
  }).format(major);
}

export function calculateSeatedDurationMinutes(createdAtUtc?: string | null): number {
  if (!createdAtUtc) return 0;
  const created = new Date(createdAtUtc).getTime();
  const now = Date.now();
  const diffMinutes = Math.floor((now - created) / 60000);
  return Math.max(0, diffMinutes);
}
