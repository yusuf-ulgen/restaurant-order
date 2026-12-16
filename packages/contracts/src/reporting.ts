import { BillTaxLineDto, PaymentMethodTotalsDto } from './billing';

/**
 * Satış, masanın kapandığı güne; tahsilat, ödemenin alındığı güne yazılır. Günler (`yyyy-MM-dd`) ve saatler
 * şubenin saat dilimindedir.
 */
export interface SalesReportDto {
  currency: string;
  from: string;
  to: string;
  billCount: number;
  grossSalesMinorUnits: number;
  discountsMinorUnits: number;
  netSalesMinorUnits: number;
  taxMinorUnits: number;
  serviceChargeMinorUnits: number;
  totalSalesMinorUnits: number;
  averageBillMinorUnits: number;
  taxBreakdown: BillTaxLineDto[];
  payments: PaymentMethodTotalsDto[];
  days: { date: string; billCount: number; totalSalesMinorUnits: number }[];
  hours: { hour: number; billCount: number; totalSalesMinorUnits: number }[];
  /** `listAmountMinorUnits`: indirim ve servis ücreti öncesi liste tutarı. */
  topItems: { itemName: string; quantity: number; listAmountMinorUnits: number }[];
  otherCurrencyBillCount: number;
}

export interface QueueStatusDto {
  queue: 'Kitchen' | 'Bar';
  waitingTicketCount: number;
  oldestWaitMinutes: number;
  averagePreparationMinutes?: number | null;
}

export interface DashboardDto {
  generatedAtUtc: string;
  openTableCount: number;
  billRequestedTableCount: number;
  tableCount: number;
  queues: QueueStatusDto[];
  outOfStockItemCount: number;
  today: SalesReportDto;
}

export interface BranchSalesDto {
  branchId: string;
  branchName: string;
  currency: string;
  billCount: number;
  totalSalesMinorUnits: number;
  averageBillMinorUnits: number;
}
