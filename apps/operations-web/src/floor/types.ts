import { TableFloorStatusDto } from '@restaurant-order/contracts';
import type { IconName } from '@restaurant-order/ui';

export type TableOperationalStatus =
  | 'Available'
  | 'Seated'
  | 'OrderPending'
  | 'ReadyToServe'
  | 'BillRequested'
  | 'Inactive';

export interface TableStatusVisual {
  label: string;
  /** Durumun kenar rengi (tasarım değişkeni). */
  color: string;
  badgeVariant: 'success' | 'primary' | 'warning' | 'danger' | 'neutral';
  icon: IconName;
  description: string;
}

export const TABLE_STATUS_VISUALS: Record<TableOperationalStatus, TableStatusVisual> = {
  Available: {
    label: 'Boş',
    color: 'var(--ro-color-success)',
    badgeVariant: 'success',
    icon: 'check',
    description: 'Masa müsait ve yeni oturum açılabilir',
  },
  Seated: {
    label: 'Oturuldu',
    color: 'var(--ro-color-info)',
    badgeVariant: 'primary',
    icon: 'users',
    description: 'Müşteri masada, henüz sipariş verilmedi',
  },
  OrderPending: {
    label: 'Sipariş Hazırlanıyor',
    color: 'var(--ro-color-warning)',
    badgeVariant: 'warning',
    icon: 'clock',
    description: 'Sipariş mutfakta veya barda hazırlanıyor',
  },
  ReadyToServe: {
    label: 'Servise Hazır',
    color: 'var(--ro-color-accent)',
    badgeVariant: 'primary',
    icon: 'utensils',
    description: 'Hazırlanan ürünler masaya servis edilmeyi bekliyor',
  },
  BillRequested: {
    label: 'Hesap İstendi',
    color: 'var(--ro-color-danger)',
    badgeVariant: 'danger',
    icon: 'receipt',
    description: 'Müşteri hesap istedi, ödeme veya kapanış bekleniyor',
  },
  Inactive: {
    label: 'Kullanım Dışı',
    color: 'var(--ro-color-border-strong)',
    badgeVariant: 'neutral',
    icon: 'ban',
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
