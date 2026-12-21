import React from 'react';
import { Card } from '../components/Card';

export interface StorefrontProps {
  children: React.ReactNode;
  as?: 'div' | 'main';
  /** Ekranın tamamını kaplar. Uygulama kabuğunun içinde kullanılırken kapatılır. */
  isFullScreen?: boolean;
  /** Geniş ekranda koyu panelde büyük harflerle yazılan kısa ad (ör. "Demo Lezzet"). */
  mark?: string;
}

/** Giriş ve karşılama ekranlarının zemini: koyu panel ve mermer zemin. */
export const Storefront: React.FC<StorefrontProps> = ({ children, as: Tag = 'div', isFullScreen = true, mark }) => (
  <Tag
    className={`ro-storefront${isFullScreen ? ' ro-storefront--screen' : ''}`}
    data-testid="storefront"
    data-mark={mark ?? ''}
  >
    {children}
  </Tag>
);

export interface ShopCardProps {
  children: React.ReactNode;
  /** Eski sürümden kalan süs simgesi; yeni tasarımda çizilmez. */
  sign?: string;
  maxWidth?: number;
  /** Eski sürümden kalır; tente artık çizilmez. */
  hasAwning?: boolean;
}

/** Giriş formu çerçevesi: düz beyaz kart, derin gölge. */
export const ShopCard: React.FC<ShopCardProps> = ({ children, maxWidth = 420 }) => (
  <div className="ro-shop-card" style={{ maxWidth }}>
    <Card padding="lg" data-shop-card-body="">
      {children}
    </Card>
  </div>
);
