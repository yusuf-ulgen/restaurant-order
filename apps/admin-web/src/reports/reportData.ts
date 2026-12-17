import { SalesReportDto, PAYMENT_METHOD_LABELS } from '@restaurant-order/contracts';

export interface DateRange {
  from: string;
  to: string;
}

const iso = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
const daysBefore = (today: Date, days: number) => new Date(today.getFullYear(), today.getMonth(), today.getDate() - days);

export const PRESETS: { label: string; range: (today: Date) => DateRange }[] = [
  { label: 'Bugün', range: (t) => ({ from: iso(t), to: iso(t) }) },
  { label: 'Dün', range: (t) => ({ from: iso(daysBefore(t, 1)), to: iso(daysBefore(t, 1)) }) },
  { label: 'Son 7 gün', range: (t) => ({ from: iso(daysBefore(t, 6)), to: iso(t) }) },
  { label: 'Son 30 gün', range: (t) => ({ from: iso(daysBefore(t, 29)), to: iso(t) }) },
  { label: 'Bu ay', range: (t) => ({ from: iso(new Date(t.getFullYear(), t.getMonth(), 1)), to: iso(t) }) },
];

/** Sunucuyla aynı sınır: en çok 92 gün. */
export function rangeError({ from, to }: DateRange): string | null {
  if (!from || !to) return 'Başlangıç ve bitiş tarihini seçin.';
  const days = (Date.parse(to) - Date.parse(from)) / 86_400_000;
  if (days < 0) return 'Bitiş tarihi başlangıçtan önce olamaz.';
  return days >= 92 ? 'Rapor en çok 92 günü kapsayabilir.' : null;
}

export const shortDate = (date: string) => `${date.slice(8, 10)}.${date.slice(5, 7)}`;
export const longDate = (date: string) => `${date.slice(8, 10)}.${date.slice(5, 7)}.${date.slice(0, 4)}`;
export const hourTitle = (hour: number) => `${String(hour).padStart(2, '0')}:00–${String((hour + 1) % 24).padStart(2, '0')}:00`;

/** Hesap tablosu, bu karakterlerle başlayan hücreyi formül sayar; metin hücreleri bu yüzden etkisizleştirilir. */
const text = (value: string) => {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[";\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};
const amount = (minorUnits: number) => (minorUnits / 100).toFixed(2).replace('.', ',');

/** Türkçe Excel'in doğrudan açabildiği biçim: noktalı virgülle ayrılmış, ondalık virgüllü, UTF-8 BOM'lu. */
export function toCsv(report: SalesReportDto, branchName: string): string {
  const rows: string[][] = [
    ['Şube', text(branchName)],
    ['Dönem', `${longDate(report.from)} - ${longDate(report.to)}`],
    ['Para birimi', report.currency],
    [],
    ['Kapanan hesap', String(report.billCount)],
    ['Toplam satış', amount(report.totalSalesMinorUnits)],
    ['İndirimler', amount(report.discountsMinorUnits)],
    ['Vergisiz satış', amount(report.netSalesMinorUnits)],
    ...report.taxBreakdown.map((t) => [`KDV %${String(t.taxRateBasisPoints / 100).replace('.', ',')}`, amount(t.taxMinorUnits)]),
    ['Servis ücreti', amount(report.serviceChargeMinorUnits)],
    [],
    ['Ödeme yöntemi', 'Adet', 'Tahsilat', 'Bahşiş', 'İade'],
    ...report.payments.map((p) => [
      PAYMENT_METHOD_LABELS[p.method], String(p.paymentCount), amount(p.collectedMinorUnits), amount(p.tipsMinorUnits), amount(p.refundedMinorUnits + p.refundedTipsMinorUnits),
    ]),
    [],
    ['Gün', 'Hesap', 'Satış'],
    ...report.days.map((d) => [longDate(d.date), String(d.billCount), amount(d.totalSalesMinorUnits)]),
    [],
    ['Ürün', 'Adet', 'Liste tutarı'],
    ...report.topItems.map((i) => [text(i.itemName), String(i.quantity), amount(i.listAmountMinorUnits)]),
  ];
  return `\uFEFF${rows.map((r) => r.join(';')).join('\r\n')}\r\n`;
}
