import React, { useState } from 'react';

export interface BarChartPoint {
  key: string;
  /** Eksen etiketi. */
  label: string;
  /** İpucu ve tabloda kullanılan tam ad. */
  title: string;
  value: number;
  detail?: string;
}

export interface BarChartProps {
  title: string;
  points: BarChartPoint[];
  formatValue: (value: number) => string;
  /** Eksen için kısa yazım. */
  formatTick: (value: number) => string;
  valueHeader: string;
}

const PLOT_HEIGHT = 180;
const BAR_COLOR = 'var(--ro-color-primary)';

/** Eksen tavanını 1, 2 veya 5'in katı olan yuvarlak bir sayıya çıkarır. */
export function niceCeiling(max: number): number {
  if (max <= 0) return 1;
  const power = 10 ** Math.floor(Math.log10(max));
  return ([1, 2, 5, 10].find((step) => step * power >= max) ?? 10) * power;
}

/** Tek serili sütun grafiği. Aynı veriler tablo olarak da açılabilir. */
export const BarChart: React.FC<BarChartProps> = ({ title, points, formatValue, formatTick, valueHeader }) => {
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const ceiling = niceCeiling(Math.max(0, ...points.map((p) => p.value)));
  const active = points.findIndex((p) => p.key === activeKey);
  const labelEvery = Math.ceil(points.length / 8);

  return (
    <figure style={{ margin: 0 }}>
      <figcaption style={{ fontWeight: 600, marginBottom: 'var(--ro-space-3)' }}>{title}</figcaption>
      <div aria-hidden="true" style={{ display: 'grid', gridTemplateColumns: 'auto 1fr', columnGap: '8px' }}>
        <div style={{ height: PLOT_HEIGHT, position: 'relative', fontSize: '12px', color: 'var(--ro-color-text-secondary)', minWidth: '48px' }}>
          {[1, 0.5, 0].map((r) => <span key={r} style={{ position: 'absolute', right: 0, bottom: `calc(${r * 100}% - 8px)`, whiteSpace: 'nowrap' }}>{formatTick(ceiling * r)}</span>)}
        </div>
        <div style={{ height: PLOT_HEIGHT, position: 'relative' }} onMouseLeave={() => setActiveKey(null)}>
          {[1, 0.5, 0].map((r) => <div key={r} style={{ position: 'absolute', left: 0, right: 0, bottom: `${r * 100}%`, borderTop: '1px solid var(--ro-color-border)' }} />)}
          <div style={{ position: 'absolute', inset: 0, display: 'flex' }}>
            {points.map((p) => (
              <div
                key={p.key} data-testid="chart-band" onMouseEnter={() => setActiveKey(p.key)} onClick={() => setActiveKey(p.key)}
                style={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'flex-end', justifyContent: 'center', padding: '0 1px', backgroundColor: p.key === activeKey ? 'rgba(0,0,0,0.04)' : undefined }}
              >
                <div style={{ width: '100%', maxWidth: '24px', height: `${(p.value / ceiling) * 100}%`, minHeight: p.value > 0 ? '2px' : 0, backgroundColor: BAR_COLOR, borderRadius: '4px 4px 0 0' }} />
              </div>
            ))}
          </div>
          {active >= 0 && points[active] && (
            <div
              role="tooltip"
              style={{
                position: 'absolute', top: 0, left: `${((active + 0.5) / points.length) * 100}%`, transform: `translateX(-${((active + 0.5) / points.length) * 100}%)`, pointerEvents: 'none',
                padding: '6px 10px', borderRadius: '6px', border: '1px solid var(--ro-color-border)', backgroundColor: 'var(--ro-color-surface)', boxShadow: '0 2px 8px rgba(0,0,0,0.12)', fontSize: '13px', whiteSpace: 'nowrap',
              }}
            >
              <div>{points[active].title}</div>
              <strong>{formatValue(points[active].value)}</strong>
              {points[active].detail && <div>{points[active].detail}</div>}
            </div>
          )}
        </div>
        <span />
        <div style={{ display: 'flex', fontSize: '12px', color: 'var(--ro-color-text-secondary)', marginTop: '4px', height: '18px' }}>
          {points.map((p, i) => (
            <span key={p.key} style={{ flex: 1, minWidth: 0, display: 'flex', justifyContent: 'center', overflow: 'visible', whiteSpace: 'nowrap' }}>
              {i % labelEvery === 0 ? p.label : ''}
            </span>
          ))}
        </div>
      </div>
      <details style={{ marginTop: 'var(--ro-space-2)' }}>
        <summary style={{ cursor: 'pointer', minHeight: '32px' }}>Tablo olarak göster</summary>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <caption style={{ position: 'absolute', width: '1px', height: '1px', overflow: 'hidden', clip: 'rect(0 0 0 0)' }}>{title}</caption>
          <thead><tr><th scope="col" style={{ textAlign: 'left' }}>Dönem</th><th scope="col" style={{ textAlign: 'right' }}>{valueHeader}</th></tr></thead>
          <tbody>
            {points.map((p) => (
              <tr key={p.key} style={{ borderTop: '1px solid var(--ro-color-border)' }}>
                <th scope="row" style={{ textAlign: 'left', fontWeight: 400 }}>{p.title}{p.detail ? ` · ${p.detail}` : ''}</th>
                <td style={{ textAlign: 'right' }}>{formatValue(p.value)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
};
