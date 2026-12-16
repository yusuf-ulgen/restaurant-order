export type PrinterCodePage = 'Pc857' | 'Windows1254' | 'Ascii';
export type PrintJobStatus = 'Pending' | 'Sending' | 'Retrying' | 'Succeeded' | 'Failed' | 'Uncertain';
export type PrintJobKind = 'StationTicket' | 'Cancellation' | 'Bill' | 'Test';

/** `columns`: satır başına karakter (58 mm kâğıtta 32, 80 mm kâğıtta 48). */
export interface SavePrinterRequest {
  name: string;
  host: string;
  port: number;
  columns: number;
  codePage: PrinterCodePage;
  stationIds: string[];
  printsUnassigned: boolean;
  printsBills: boolean;
  backupPrinterId?: string | null;
  isActive: boolean;
}

export interface PrinterDto extends SavePrinterRequest {
  id: string;
  concurrencyToken: string;
}

export interface PrintBridgeDto {
  id: string;
  name: string;
  isOnline: boolean;
  lastSeenAtUtc?: string | null;
  createdAtUtc: string;
}

/** `token` yalnızca bu yanıtta bulunur; yeniden okunamaz. */
export interface RegisteredPrintBridgeDto {
  bridge: PrintBridgeDto;
  token: string;
}

export interface PrintJobDto {
  id: string;
  kind: PrintJobKind;
  title: string;
  status: PrintJobStatus;
  printerName: string;
  failedOverFromPrinterName?: string | null;
  attemptCount: number;
  lastError?: string | null;
  needsAttention: boolean;
  isReprint: boolean;
  createdAtUtc: string;
  completedAtUtc?: string | null;
}

/** `waitingJobCount`: bir dakikadan uzun süredir basılmayı bekleyen işler. */
export interface PrintingStatusDto {
  isConfigured: boolean;
  isBridgeOnline: boolean;
  problemJobCount: number;
  waitingJobCount: number;
}
