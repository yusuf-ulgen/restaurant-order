import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { Icon, ICON_NAMES } from '../Icon';

describe('Icon', () => {
  it('etiketsiz simge süs sayılır ve ekran okuyucudan gizlenir', () => {
    const { container } = render(<Icon name="bell" />);
    expect(container.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
  });

  it('etiket verilince resim olarak okunur', () => {
    render(<Icon name="alert" label="Uyarı" />);
    expect(screen.getByRole('img', { name: 'Uyarı' })).toBeDefined();
  });

  it('her simgenin çizimi vardır', () => {
    for (const name of ICON_NAMES) {
      const { container, unmount } = render(<Icon name={name} />);
      expect(container.querySelector('path')?.getAttribute('d')?.length).toBeGreaterThan(3);
      unmount();
    }
  });
});
