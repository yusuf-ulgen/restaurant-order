import type {
  AuditEventDto, AvailabilityContract, BranchOperatingHoursContract, CategoryContract, DayClosingDto, DiningAreaContract, DiningSessionDto,
  EffectiveBranchSettingsContract, EventEnvelope, MenuContract, MenuItemContract, ModifierGroupContract, PaymentMethod, PlatformTenantDto,
  PreparationStationContract, PrintBridgeDto, PrinterDto, RestaurantTableDto, StaffMemberDto, StaffOrderItemDto, StaffOrderResponseDto,
  StaffServiceRequestDto, SubscriptionPlanDto, BillDiscountDto, BillPaymentDto, StationTicketStatus, OnlinePaymentDto,
} from '@restaurant-order/contracts';

/** Veri biçimi değişince artırılır; eski demo verisi silinip yenisi kurulur. */
export const STATE_VERSION = 1;

export interface DemoBranch { id: string; name: string; slug: string }
export interface DemoStaff extends StaffMemberDto { pin?: string | null }
export interface DemoPayment extends BillPaymentDto { refundedAtUtc?: string | null }

/** Siparişin bir istasyona giden parçası. Kalem içeriği siparişten okunur. */
export interface DemoTicket {
  id: string; branchId: string; orderId: string; tableId: string; queue: 'Kitchen' | 'Bar'; stationId: string | null;
  status: StationTicketStatus; recallCount: number; concurrencyToken: string; createdAtUtc: string;
  acknowledgedAtUtc?: string | null; readyAtUtc?: string | null; lastRecalledAtUtc?: string | null; itemIds: string[];
}

export interface DemoBill { sessionId: string; discount: BillDiscountDto | null; payments: DemoPayment[]; usedKeys: string[]; online: OnlinePaymentDto[] }

/** Kapanmış hesabın raporlarda kullanılan özeti. */
export interface ClosedBill {
  branchId: string; closedAtUtc: string; waiterId: string | null; isVoided: boolean;
  gross: number; discount: number; net: number; tax: number; service: number; total: number;
  payments: { method: PaymentMethod; amount: number; tip: number; refunded: number; refundedTip: number; toPool: boolean }[];
  items: { name: string; quantity: number; amount: number }[];
}

export interface DemoTheme { [key: string]: unknown; concurrencyToken: string }

export interface DemoState {
  version: number;
  tenantId: string;
  brandId: string;
  branches: DemoBranch[];
  settings: EffectiveBranchSettingsContract[];
  hours: BranchOperatingHoursContract[];
  theme: DemoTheme;
  tenantFlags: { flags: Record<string, boolean>; concurrencyToken: string };
  branchFlags: { branchId: string; flags: Record<string, boolean>; concurrencyToken: string }[];
  areas: DiningAreaContract[];
  stations: PreparationStationContract[];
  tables: RestaurantTableDto[];
  menus: MenuContract[];
  categories: CategoryContract[];
  items: MenuItemContract[];
  groups: ModifierGroupContract[];
  availability: AvailabilityContract[];
  staff: DemoStaff[];
  sessions: DiningSessionDto[];
  requests: StaffServiceRequestDto[];
  orders: StaffOrderResponseDto[];
  tickets: DemoTicket[];
  bills: DemoBill[];
  closedBills: ClosedBill[];
  dayClosings: (DayClosingDto & { branchId: string })[];
  printers: (PrinterDto & { branchId: string })[];
  bridges: (PrintBridgeDto & { branchId: string })[];
  tenants: PlatformTenantDto[];
  plans: SubscriptionPlanDto[];
  audit: AuditEventDto[];
  events: EventEnvelope<unknown>[];
  sequence: number;
}

export type DemoOrder = StaffOrderResponseDto;
export type DemoOrderItem = StaffOrderItemDto;

export const newId = (): string => crypto.randomUUID();
export const nowIso = (): string => new Date().toISOString();
