import React from 'react';
import { Card } from '../components/Card';

export interface StorefrontProps {
  children: React.ReactNode;
  as?: 'div' | 'main';
  /** Ekranın tamamını kaplar. Uygulama kabuğunun içinde kullanılırken kapatılır. */
  isFullScreen?: boolean;
}

/** Giriş ve karşılama ekranlarının renkli restoran zemini. */
export const Storefront: React.FC<StorefrontProps> = ({ children, as: Tag = 'div', isFullScreen = true }) => (
  <Tag className={`ro-storefront${isFullScreen ? ' ro-storefront--screen' : ''}`} data-testid="storefront">{children}</Tag>
);

export interface ShopCardProps {
  children: React.ReactNode;
  /** Kartın tepesindeki yuvarlak tabela; yalnızca süstür. */
  sign: string;
  maxWidth?: number;
  hasAwning?: boolean;
}

/** Tenteli kart: restoranın kapısı gibi görünen giriş formu çerçevesi. */
export const ShopCard: React.FC<ShopCardProps> = ({ children, sign, maxWidth = 420, hasAwning = true }) => (
  <div className="ro-shop-card" style={{ maxWidth }}>
    {hasAwning && <div className="ro-awning" aria-hidden="true" />}
    <Card padding="lg" style={{ border: 'none', boxShadow: 'none', paddingTop: hasAwning ? '44px' : undefined }}>
      <div className="ro-shop-card__sign" aria-hidden="true">{sign}</div>
      {children}
    </Card>
  </div>
);
