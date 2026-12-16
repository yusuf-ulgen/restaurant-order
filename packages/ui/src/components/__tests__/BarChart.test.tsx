import { describe, it, expect } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { BarChart, niceCeiling } from '../BarChart';
import { DataTable, StatTile } from '../DataDisplay';

describe('BarChart', () => {
  it('rounds the axis up to a readable number', () => {
    expect([0, 1, 130, 700, 1000].map(niceCeiling)).toEqual([1, 1, 200, 1000, 1000]);
  });

  it('shows the exact value of the hovered bar and a table view', () => {
    render(<BarChart title="Satış" valueHeader="Tutar" formatTick={String} formatValue={(v) => `${v} TL`} points={[{ key: 'a', label: 'A', title: 'Birinci', value: 5, detail: '1 hesap' }, { key: 'b', label: 'B', title: 'İkinci', value: 0 }]} />);
    const [first] = screen.getAllByTestId('chart-band');
    fireEvent.mouseEnter(first!);
    const tooltip = document.querySelector('[role="tooltip"]');
    expect(tooltip?.textContent).toBe('Birinci5 TL1 hesap');
    fireEvent.mouseLeave(first!.parentElement!.parentElement!);
    expect(document.querySelector('[role="tooltip"]')).toBeNull();
    expect(screen.getByText('İkinci').closest('tr')?.textContent).toContain('0 TL');
  });
});

describe('DataDisplay', () => {
  it('names the tile and the table rows', () => {
    render(<><StatTile label="Ciro" value="10" note="1 hesap" /><DataTable caption="Ödemeler" head={['Yöntem', 'Adet']} rows={[['Nakit', '2']]} /><DataTable caption="Özet" rows={[['Toplam', '3']]} /></>);
    expect(screen.getByText('1 hesap')).toBeDefined();
    expect(screen.getByRole('table', { name: 'Ödemeler' }).textContent).toContain('Nakit2');
    expect(screen.getByRole('rowheader', { name: 'Toplam' })).toBeDefined();
  });
});
