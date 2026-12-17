import React from 'react';
import { Card } from './Card';

/** Tek sayılık gösterge. */
export const StatTile: React.FC<{ label: string; value: string; note?: string }> = ({ label, value, note }) => (
  <Card padding="md" className="ro-stat">
    <div style={{ color: 'var(--ro-color-text-secondary)', fontSize: 'var(--ro-font-size-sm)', fontWeight: 600 }}>{label}</div>
    <div style={{ fontSize: '1.8rem', fontWeight: 700, fontFamily: 'var(--ro-font-display)' }}>{value}</div>
    {note && <div style={{ fontSize: 'var(--ro-font-size-sm)' }}>{note}</div>}
  </Card>
);

export const tileGrid: React.CSSProperties = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 'var(--ro-space-3)' };

/** Salt okunur tablo. İlk sütun satırın adıdır ve benzersiz olmalıdır. */
export const DataTable: React.FC<{ caption: string; head?: string[]; rows: string[][] }> = ({ caption, head, rows }) => (
  <div style={{ overflowX: 'auto' }}>
    <table style={{ width: '100%', borderCollapse: 'collapse' }}>
      <caption style={{ textAlign: 'left', fontWeight: 600, paddingBottom: 'var(--ro-space-2)' }}>{caption}</caption>
      {head && <thead style={{ color: 'var(--ro-color-text-secondary)' }}><tr>{head.map((h, i) => <th key={h} scope="col" style={{ textAlign: i === 0 ? 'left' : 'right', padding: i === 0 ? '4px 8px 4px 0' : '4px 0 4px 8px' }}>{h}</th>)}</tr></thead>}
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
