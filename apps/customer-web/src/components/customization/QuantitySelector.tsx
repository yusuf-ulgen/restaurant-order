import React from 'react';
import { Icon } from '@restaurant-order/ui';

export interface QuantitySelectorProps {
  quantity: number;
  onChangeQuantity: (quantity: number) => void;
  min?: number;
  max?: number;
}

export const QuantitySelector: React.FC<QuantitySelectorProps> = ({
  quantity,
  onChangeQuantity,
  min = 1,
  max = 99,
}) => {
  return (
    <div className="cw-qty-row" data-testid="quantity-selector">
      <span className="cw-section-title" id="quantity-label">Adet</span>
      <div className="cw-stepper" role="group" aria-labelledby="quantity-label">
        <button
          type="button"
          onClick={() => quantity > min && onChangeQuantity(quantity - 1)}
          disabled={quantity <= min}
          aria-label="Miktarı azalt"
          data-testid="quantity-decrement-btn"
        >
          <Icon name="minus" size={18} />
        </button>
        <span
          className="ro-figure cw-stepper__value"
          data-testid="quantity-display"
          role="status"
          aria-live="polite"
        >
          {quantity}
        </span>
        <button
          type="button"
          onClick={() => quantity < max && onChangeQuantity(quantity + 1)}
          disabled={quantity >= max}
          aria-label="Miktarı artır"
          data-testid="quantity-increment-btn"
        >
          <Icon name="plus" size={18} />
        </button>
      </div>
    </div>
  );
};
