import React from 'react';
import { BarChart, DataTable } from '@restaurant-order/ui';
import { SalesReportDto } from '@restaurant-order/contracts';
import { formatCurrency } from '../catalog/currencyUtils';
import { hourTitle, longDate, shortDate } from './reportData';

const bills = (count: number) => `${count} hesap`;
/** Eksen yazımı küsuratsızdır; tam tutar ipucunda ve tabloda bulunur. */
const tick = (minorUnits: number) => new Intl.NumberFormat('tr-TR', { notation: minorUnits >= 1_000_000 ? 'compact' : 'standard', maximumFractionDigits: 1 }).format(minorUnits / 100);

export const HourlyChart: React.FC<{ report: SalesReportDto }> = ({ report }) => (
  <BarChart
    title={`Saatlere göre satış (${report.currency})`} valueHeader="Satış" formatTick={tick} formatValue={(v) => formatCurrency(v, report.currency)}
    points={report.hours.map((h) => ({ key: String(h.hour), label: String(h.hour).padStart(2, '0'), title: hourTitle(h.hour), value: h.totalSalesMinorUnits, detail: bills(h.billCount) }))}
  />
);

export const DailyChart: React.FC<{ report: SalesReportDto }> = ({ report }) => (
  <BarChart
    title={`Günlere göre satış (${report.currency})`} valueHeader="Satış" formatTick={tick} formatValue={(v) => formatCurrency(v, report.currency)}
    points={report.days.map((d) => ({ key: d.date, label: shortDate(d.date), title: longDate(d.date), value: d.totalSalesMinorUnits, detail: bills(d.billCount) }))}
  />
);

export const TopItemsTable: React.FC<{ report: SalesReportDto }> = ({ report }) =>
  report.topItems.length === 0 ? <p style={{ margin: 0 }}>Bu dönemde satılan ürün yok.</p> : (
    <DataTable caption="En çok satanlar" head={['Ürün', 'Adet', 'Liste tutarı']} rows={report.topItems.map((i) => [i.itemName, String(i.quantity), formatCurrency(i.listAmountMinorUnits, report.currency)])} />
  );
