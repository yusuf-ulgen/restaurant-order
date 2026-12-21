import React from 'react';
import { Button } from '@restaurant-order/ui';
import { formatCurrency } from '../../utils/menuUtils';

export interface PricePreviewBarProps {
  unitPriceMinorUnits: number;
  lineTotalMinorUnits: number;
  currency: string;
  quantity: number;
  isValid: boolean;
  isItemAvailable: boolean;
  onAddToCart: () => void;
}

/** Ürün sayfasının altına yapışan tutar ve "Sepete ekle" düğmesi. */
export const PricePreviewBar: React.FC<PricePreviewBarProps> = ({
  unitPriceMinorUnits,
  lineTotalMinorUnits,
  currency,
  quantity,
  isValid,
  isItemAvailable,
  onAddToCart,
}) => {
  const lineTotal = formatCurrency(lineTotalMinorUnits, currency);

  return (
    <div className="cw-dock" data-testid="price-preview-bar">
      <div className="cw-dock__line">
        <span>
          Birim fiyat <span data-testid="unit-price-display">{formatCurrency(unitPriceMinorUnits, currency)}</span>
        </span>
        <span>
          {quantity} adet toplam <strong data-testid="line-total-display">{lineTotal}</strong>
        </span>
      </div>

      <Button
        type="button"
        variant="primary"
        size="lg"
        className="cw-cta"
        disabled={!isValid || !isItemAvailable}
        onClick={onAddToCart}
        data-testid="add-to-cart-cta-btn"
      >
        <span>Sepete Ekle</span>
        <span className="ro-figure">{lineTotal}</span>
      </Button>

      <p className="cw-fineprint" data-testid="price-disclaimer-note">
        Tutar ön izlemedir; sipariş gönderilirken güncel fiyat esas alınır.
      </p>
    </div>
  );
};
