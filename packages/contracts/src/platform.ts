export type TenantStatus = 'Active' | 'Suspended' | 'Closed';

export interface PlatformTenantDto {
  id: string;
  name: string;
  slug: string;
  status: TenantStatus;
  createdAtUtc: string;
  concurrencyToken: string;
  activeBranches: number;
  openTables: number;
  planId?: string | null;
  planName?: string | null;
}

export interface PlatformTenantPageDto {
  items: PlatformTenantDto[];
  totalCount: number;
  page: number;
  pageSize: number;
}

export interface CreateTenantRequest {
  name: string;
  slug: string;
  brandName: string;
  branchName: string;
  branchSlug: string;
  timezone: string;
  currency: string;
  adminEmail: string;
  adminName?: string | null;
  planId?: string | null;
}

export interface SavePlanRequest {
  name: string;
  monthlyFeeMinorUnits: number;
  currency: string;
  /** Yüzde birin yüzde biri: 250 = %2,5. */
  commissionBasisPoints: number;
  fixedFeeMinorUnits: number;
  isActive: boolean;
}

export interface SubscriptionPlanDto extends SavePlanRequest {
  id: string;
  concurrencyToken: string;
  activeTenants: number;
}

export interface TenantVolumeDto {
  tenantId: string;
  tenantName: string;
  currency: string;
  billCount: number;
  volumeMinorUnits: number;
}

export interface TenantCommissionDto {
  tenantId: string;
  tenantName: string;
  currency: string;
  paymentCount: number;
  volumeMinorUnits: number;
  commissionMinorUnits: number;
}

export interface PlatformRevenueDto {
  month: string;
  /** Etkin işletmelerin bugünkü planlarına göre aylık toplam; fatura değildir. */
  monthlyPlanFees: { currency: string; amountMinorUnits: number }[];
  volumes: TenantVolumeDto[];
  /** O ay alınan çevrim içi ödemelerin, iadeler düşülmüş komisyonu. */
  commissions: TenantCommissionDto[];
}

export interface AuditEventDto {
  id: string;
  source: 'Tenant' | 'Platform';
  eventType: string;
  createdAtUtc: string;
  tenantId?: string | null;
  tenantName?: string | null;
  actorEmail?: string | null;
  ipAddress?: string | null;
  detailsJson?: string | null;
}

export interface AuditPageDto {
  items: AuditEventDto[];
  hasMore: boolean;
}

export interface QueueHealthDto {
  queue: 'Events' | 'Push' | 'Identity' | 'Printing';
  pending: number;
  oldestPendingAtUtc?: string | null;
  /** Son 24 saatte kalıcı olarak başarısız olan kayıtlar. */
  failed: number;
}

export interface PlatformHealthDto {
  checkedAtUtc: string;
  databaseMilliseconds: number;
  isRedisHealthy: boolean;
  redisMilliseconds: number;
  queues: QueueHealthDto[];
  /** Yalnızca isteği yanıtlayan API örneğine aittir. */
  instance: {
    slot: string;
    startedAtUtc: string;
    staffConnections: number;
    customerConnections: number;
    minutes: { minuteUtc: string; requests: number; serverErrors: number }[];
  };
}
