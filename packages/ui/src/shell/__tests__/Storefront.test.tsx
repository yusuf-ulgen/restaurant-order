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
  it('süs simgesi ve tente çizmeden içeriği gösterir', () => {
    const { container } = render(<ShopCard sign="🍽️">Giriş</ShopCard>);
    expect(container.querySelector('.ro-awning')).toBeNull();
    expect(screen.queryByText('🍽️')).toBeNull();
    expect(screen.getByText('Giriş')).toBeDefined();
  });

  it('geniş ekran paneline kısa adı taşır', () => {
    render(<Storefront mark="Demo Lezzet">İçerik</Storefront>);
    expect(screen.getByTestId('storefront').getAttribute('data-mark')).toBe('Demo Lezzet');
  });
});
