import React from 'react';
import type { RuntimeItemVariant } from '@restaurant-order/contracts';
import { formatCurrency } from '../../utils/menuUtils';

export interface VariantSelectorProps {
  variants: RuntimeItemVariant[];
  selectedVariantId: string | null;
  onSelectVariant: (variantId: string) => void;
  currency: string;
  error?: string;
}

export const VariantSelector: React.FC<VariantSelectorProps> = ({
  variants,
  selectedVariantId,
  onSelectVariant,
  currency,
  error,
}) => {
  if (!variants || variants.length === 0) return null;

  return (
    <fieldset
      className="cw-group"
      data-testid="variant-selector"
      aria-describedby={error ? 'variant-error-msg' : undefined}
    >
      <div className="cw-group__head">
        <legend>Porsiyon</legend>
        <span className="cw-group__rule" data-required="true">Zorunlu</span>
      </div>

      {error && (
        <div id="variant-error-msg" role="alert" className="cw-group__error">
          {error}
        </div>
      )}

      <div className="cw-options">
        {variants.map((v) => {
          const isOutOfStock = !v.isAvailable;
          const price = formatCurrency(v.absolutePriceMinorUnits, currency);
          return (
            <label key={v.id} className="cw-option" data-testid={`variant-option-${v.id}`}>
              <input
                type="radio"
                name="item-variant"
                value={v.id}
                checked={selectedVariantId === v.id}
                disabled={isOutOfStock}
                onChange={() => !isOutOfStock && onSelectVariant(v.id)}
                aria-label={`${v.name} - ${price}${isOutOfStock ? ' (Tükendi)' : ''}`}
              />
              <span className="cw-option__name">{v.name}</span>
              {isOutOfStock && <span className="cw-option__sold">Tükendi</span>}
              <span className="cw-option__price">{price}</span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
};
