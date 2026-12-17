import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { ShopCard, Storefront } from '../Storefront';

describe('Storefront', () => {
  it('istenen etiketle tam ekran çizilir', () => {
    render(<Storefront as="main">İçerik</Storefront>);
    expect(screen.getByRole('main').className).toContain('ro-storefront--screen');
  });

  it('kabuk içinde tam ekran yüksekliği dayatmaz', () => {
    render(<Storefront isFullScreen={false}>İçerik</Storefront>);
    expect(screen.getByTestId('storefront').className).toBe('ro-storefront');
  });
});

describe('ShopCard', () => {
  it('tente ve tabela ekran okuyucudan gizlenir', () => {
    const { container } = render(<ShopCard sign="🍽️">Giriş</ShopCard>);
    expect(container.querySelector('.ro-awning')?.getAttribute('aria-hidden')).toBe('true');
    expect(screen.getByText('🍽️').getAttribute('aria-hidden')).toBe('true');
    expect(screen.getByText('Giriş')).toBeDefined();
  });

  it('tente kapatılabilir', () => {
    const { container } = render(<ShopCard sign="🍽️" hasAwning={false}>Giriş</ShopCard>);
    expect(container.querySelector('.ro-awning')).toBeNull();
  });
});
