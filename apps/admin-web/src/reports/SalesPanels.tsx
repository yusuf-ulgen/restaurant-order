import React from 'react';
import { Card } from '@restaurant-order/ui';
import { SalesReportDto } from '@restaurant-order/contracts';
import { formatCurrency } from '../catalog/currencyUtils';
import { BarChart } from './BarChart';
import { hourTitle, longDate, shortDate } from './reportData';

export const StatTile: React.FC<{ label: string; value: string; note?: string }> = ({ label, value, note }) => (
  <Card padding="md">
    <div style={{ color: 'var(--ro-color-text-secondary)', fontSize: 'var(--ro-font-size-sm)' }}>{label}</div>
    <div style={{ fontSize: '1.6rem', fontWeight: 700 }}>{value}</div>
    {note && <div style={{ fontSize: 'var(--ro-font-size-sm)' }}>{note}</div>}
  </Card>
);

export const tileGrid: React.CSSProperties = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 'var(--ro-space-3)' };

export const DataTable: React.FC<{ caption: string; head?: string[]; rows: string[][] }> = ({ caption, head, rows }) => (
  <div style={{ overflowX: 'auto' }}>
    <table style={{ width: '100%', borderCollapse: 'collapse' }}>
      <caption style={{ textAlign: 'left', fontWeight: 600, paddingBottom: 'var(--ro-space-2)' }}>{caption}</caption>
      {head && <thead><tr>{head.map((h, i) => <th key={h} scope="col" style={{ textAlign: i === 0 ? 'left' : 'right', padding: i === 0 ? '4px 8px 4px 0' : '4px 0 4px 8px' }}>{h}</th>)}</tr></thead>}
      <tbody>
        {rows.map((r) => (
          <tr key={r[0]} style={{ borderTop: '1px solid var(--ro-color-border)' }}>
            <th scope="row" style={{ textAlign: 'left', fontWeight: 400, padding: '6px 8px 6px 0', overflowWrap: 'anywhere' }}>{r[0]}</th>
            {r.slice(1).map((c, i) => <td key={i} style={{ textAlign: 'right', whiteSpace: 'nowrap', paddingLeft: '8px' }}>{c}</td>)}
          </tr>
        ))}
      </tbody>
    </table>
  </div>
);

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
