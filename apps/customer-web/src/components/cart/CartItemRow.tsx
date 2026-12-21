import React, { useState, useMemo } from 'react';
import type { DraftCartLine, CartValidationIssue, RuntimeMenuReadModel, RuntimeMenuItem } from '@restaurant-order/contracts';
import { Button, Icon } from '@restaurant-order/ui';
import { formatCurrency } from '../../utils/menuUtils';

export interface CartItemRowProps {
  line: DraftCartLine;
  runtimeMenu?: RuntimeMenuReadModel | null;
  issue?: CartValidationIssue;
  onUpdateQuantity: (signature: string, quantity: number) => void;
  onRemoveLine: (signature: string) => void;
  currency: string;
}

export interface CartItemDisplayInfo {
  itemName: string;
  variantName: string | null;
  modifierOptionNames: string[];
  isItemRemoved: boolean;
}

export function resolveCartItemDisplay(
  line: DraftCartLine,
  runtimeMenu?: RuntimeMenuReadModel | null
): CartItemDisplayInfo {
  if (!runtimeMenu?.menus) {
    return {
      itemName: 'Seçilen Ürün',
      variantName: line.variantId ? 'Seçilen Varyant' : null,
      modifierOptionNames: line.selectedModifierOptionIds.map(() => 'Ek Seçenek'),
      isItemRemoved: false,
    };
  }

  let foundItem: RuntimeMenuItem | null = null;
  for (const menu of runtimeMenu.menus) {
    for (const cat of menu.categories) {
      const match = cat.items.find((item) => item.id === line.menuItemId);
      if (match) {
        foundItem = match;
        break;
      }
    }
    if (foundItem) break;
  }

  if (!foundItem) {
    return {
      itemName: 'Menüden Kaldırılan Ürün',
      variantName: null,
      modifierOptionNames: [],
      isItemRemoved: true,
    };
  }

  let variantName: string | null = null;
  if (line.variantId) {
    const v = foundItem.variants.find((variant) => variant.id === line.variantId);
    variantName = v ? v.name : 'Seçenek';
  }

  const modifierOptionNames: string[] = [];
  for (const optId of line.selectedModifierOptionIds) {
    let optName: string | null = null;
    for (const group of foundItem.modifierGroups) {
      const opt = group.options.find((o) => o.id === optId);
      if (opt) {
        optName = opt.name;
        break;
      }
    }
    modifierOptionNames.push(optName || 'Ek Lezzet');
  }

  return {
    itemName: foundItem.name,
    variantName,
    modifierOptionNames,
    isItemRemoved: false,
  };
}

export const CartItemRow: React.FC<CartItemRowProps> = ({
  line,
  runtimeMenu,
  issue,
  onUpdateQuantity,
  onRemoveLine,
  currency,
}) => {
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);

  const displayInfo = useMemo(
    () => resolveCartItemDisplay(line, runtimeMenu),
    [line, runtimeMenu]
  );

  const isBlocking =
    displayInfo.isItemRemoved ||
    (issue &&
      (issue.type === 'item_removed' ||
        issue.type === 'item_unavailable' ||
        issue.type === 'variant_removed' ||
        issue.type === 'variant_unavailable' ||
        issue.type === 'modifier_removed'));

  return (
    <div
      className="cw-line"
      data-blocked={Boolean(isBlocking)}
      data-testid={`cart-item-row-${line.configurationSignature}`}
    >
      <div className="cw-line__head">
        <div style={{ minWidth: 0 }}>
          <span className="cw-line__name" data-testid={`cart-item-name-${line.configurationSignature}`}>
            {displayInfo.itemName}
          </span>
          {displayInfo.variantName && (
            <span
              className="cw-line__sub"
              style={{ marginLeft: 'var(--ro-space-1)' }}
              data-testid={`cart-item-variant-${line.configurationSignature}`}
            >
              ({displayInfo.variantName})
            </span>
          )}
        </div>
        <span className="ro-figure cw-line__price" data-testid={`line-total-${line.configurationSignature}`}>
          {formatCurrency(line.lineTotalMinorUnits, currency)}
        </span>
      </div>

      {displayInfo.modifierOptionNames.length > 0 && (
        <div className="cw-line__sub" data-testid={`cart-item-modifiers-${line.configurationSignature}`}>
          {displayInfo.modifierOptionNames.join(', ')}
        </div>
      )}

      {line.customerNote && (
        <div className="cw-line__note" data-testid={`cart-item-note-${line.configurationSignature}`}>
          Not: {line.customerNote}
        </div>
      )}

      {issue && (
        <div role="alert" className="cw-line__issue" data-testid={`cart-issue-${line.configurationSignature}`}>
          <Icon name="alert" size={16} />
          <span>
            {issue.message}
            {issue.previousUnitPriceMinorUnits !== undefined && issue.currentUnitPriceMinorUnits !== undefined && (
              <span style={{ marginLeft: '4px' }}>
                ({formatCurrency(issue.previousUnitPriceMinorUnits, currency)} →{' '}
                {formatCurrency(issue.currentUnitPriceMinorUnits, currency)})
              </span>
            )}
          </span>
        </div>
      )}

      <div className="cw-line__controls">
        <div className="cw-stepper cw-stepper--sm">
          <button
            type="button"
            onClick={() => onUpdateQuantity(line.configurationSignature, line.quantity - 1)}
            aria-label="Adedi azalt"
            data-testid={`cart-decrement-${line.configurationSignature}`}
          >
            <Icon name="minus" size={16} />
          </button>
          <span className="ro-figure cw-stepper__value" data-testid={`cart-qty-${line.configurationSignature}`}>
            {line.quantity}
          </span>
          <button
            type="button"
            onClick={() => onUpdateQuantity(line.configurationSignature, line.quantity + 1)}
            disabled={line.quantity >= 99}
            aria-label="Adedi artır"
            data-testid={`cart-increment-${line.configurationSignature}`}
          >
            <Icon name="plus" size={16} />
          </button>
        </div>

        {showDeleteConfirm ? (
          <div className="cw-line__confirm">
            <span>Silinsin mi?</span>
            <Button
              type="button"
              variant="danger"
              size="sm"
              style={{ minHeight: '44px' }}
              onClick={() => onRemoveLine(line.configurationSignature)}
              data-testid={`confirm-delete-${line.configurationSignature}`}
            >
              Evet
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              style={{ minHeight: '44px' }}
              onClick={() => setShowDeleteConfirm(false)}
              data-testid={`cancel-delete-${line.configurationSignature}`}
            >
              Vazgeç
            </Button>
          </div>
        ) : (
          <button
            type="button"
            className="cw-text-btn cw-text-btn--quiet"
            onClick={() => setShowDeleteConfirm(true)}
            aria-label={`${displayInfo.itemName} ürününü sepetten çıkar`}
            data-testid={`remove-line-${line.configurationSignature}`}
          >
            <Icon name="trash" size={16} />
            Kaldır
          </button>
        )}
      </div>
    </div>
  );
};
