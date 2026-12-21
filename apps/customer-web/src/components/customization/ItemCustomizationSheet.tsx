import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { allergenTagLabel, dietaryTagLabel, type RuntimeMenuItem, type DraftCartLine } from '@restaurant-order/contracts';
import { BottomSheet, Button, Icon, getMenuVisual } from '@restaurant-order/ui';
import { formatCurrency, sanitizeImageUrl } from '../../utils/menuUtils';
import { getMenuInitials } from '../../utils/menuTile';
import {
  normalizeCustomerNote,
  generateConfigurationSignature,
  calculateItemPrice,
  validateCustomization,
} from '../../utils/customizationUtils';
import { VariantSelector } from './VariantSelector';
import { ModifierGroupSection } from './ModifierGroupSection';
import { QuantitySelector } from './QuantitySelector';
import { CustomerNoteInput } from './CustomerNoteInput';
import { PricePreviewBar } from './PricePreviewBar';

export interface ItemCustomizationSheetProps {
  item: RuntimeMenuItem | null;
  currency: string;
  isOpen: boolean;
  onClose: () => void;
  avoidedAllergens?: string[];
  onAddToCart?: (cartLine: DraftCartLine) => void;
}

export const ItemCustomizationSheet: React.FC<ItemCustomizationSheetProps> = ({
  item,
  currency,
  isOpen,
  onClose,
  avoidedAllergens = [],
  onAddToCart,
}) => {
  const [selectedVariantId, setSelectedVariantId] = useState<string | null>(null);
  const [selectedModifiers, setSelectedModifiers] = useState<Record<string, string[]>>({});
  const [quantity, setQuantity] = useState<number>(1);
  const [customerNote, setCustomerNote] = useState<string>('');
  const [groupErrors, setGroupErrors] = useState<Record<string, string>>({});
  const [imageFailed, setImageFailed] = useState<boolean>(false);

  // Initialize and reset state when item or isOpen changes
  const resetCustomizationState = useCallback(() => {
    if (!item) return;

    setImageFailed(false);
    setQuantity(1);
    setCustomerNote('');
    setGroupErrors({});

    // 1. Variant initialization:
    // If variants exist, pick default ONLY if it is available. If default is out of stock, do not auto-select another.
    if (item.variants && item.variants.length > 0) {
      const defaultVariant = item.variants.find((v) => v.isDefault && v.isAvailable);
      setSelectedVariantId(defaultVariant ? defaultVariant.id : null);
    } else {
      setSelectedVariantId(null);
    }

    // 2. Modifiers initialization:
    // Select default options up to group.maxSelections
    const initialModifiers: Record<string, string[]> = {};
    for (const group of item.modifierGroups || []) {
      const defaultOptions = (group.options || [])
        .filter((o) => o.isDefault)
        .slice(0, group.maxSelections)
        .map((o) => o.id);
      initialModifiers[group.id] = defaultOptions;
    }
    setSelectedModifiers(initialModifiers);
  }, [item]);

  useEffect(() => {
    if (isOpen) {
      resetCustomizationState();
    }
  }, [isOpen, resetCustomizationState]);

  // Handle modifier option toggling
  const handleToggleModifierOption = (groupId: string, optionId: string) => {
    if (!item) return;
    const group = (item.modifierGroups || []).find((g) => g.id === groupId);
    if (!group) return;

    setSelectedModifiers((prev) => {
      const currentSelected = prev[groupId] || [];
      const isAlreadySelected = currentSelected.includes(optionId);

      // Single-choice (maxSelections === 1)
      if (group.maxSelections === 1) {
        if (isAlreadySelected) {
          // If optional (minSelections === 0), allow deselection
          if (group.minSelections === 0) {
            setGroupErrors((errs) => {
              const next = { ...errs };
              delete next[groupId];
              return next;
            });
            return { ...prev, [groupId]: [] };
          }
          return prev;
        }
        // Replace selection
        setGroupErrors((errs) => {
          const next = { ...errs };
          delete next[groupId];
          return next;
        });
        return { ...prev, [groupId]: [optionId] };
      }

      // Multi-choice (maxSelections > 1)
      if (isAlreadySelected) {
        // Deselect option
        const nextSelected = currentSelected.filter((id) => id !== optionId);
        setGroupErrors((errs) => {
          const next = { ...errs };
          delete next[groupId];
          return next;
        });
        return { ...prev, [groupId]: nextSelected };
      }

      // Trying to add new selection
      if (currentSelected.length >= group.maxSelections) {
        // Do NOT silently remove old selection; show explicit error
        setGroupErrors((errs) => ({
          ...errs,
          [groupId]: `Bu gruptan en fazla ${group.maxSelections} seçim yapabilirsiniz.`,
        }));
        return prev;
      }

      // Add selection
      setGroupErrors((errs) => {
        const next = { ...errs };
        delete next[groupId];
        return next;
      });
      return { ...prev, [groupId]: [...currentSelected, optionId] };
    });
  };

  const handleSelectVariant = (variantId: string) => {
    setSelectedVariantId(variantId);
    setGroupErrors((errs) => {
      const next = { ...errs };
      delete next.variant;
      return next;
    });
  };

  // Flatten selected modifier IDs for pricing and validation
  const allSelectedModifierOptionIds = useMemo(() => {
    return Object.values(selectedModifiers).flat();
  }, [selectedModifiers]);

  // Validation
  const validationResult = useMemo(() => {
    if (!item) return { isValid: false, errors: {} };
    return validateCustomization({
      item,
      selectedVariantId,
      selectedModifiers,
    });
  }, [item, selectedVariantId, selectedModifiers]);

  // Combined errors (validation errors + interactive limit warnings)
  const combinedErrors = useMemo(() => {
    return {
      ...validationResult.errors,
      ...groupErrors,
    };
  }, [validationResult.errors, groupErrors]);

  // Dynamic price preview calculation
  const priceCalculation = useMemo(() => {
    if (!item) {
      return { unitPriceMinorUnits: 0, lineTotalMinorUnits: 0 };
    }

    try {
      return calculateItemPrice({
        item,
        selectedVariantId,
        selectedModifierOptionIds: allSelectedModifierOptionIds,
        quantity,
      });
    } catch {
      return {
        unitPriceMinorUnits: item.basePriceMinorUnits,
        lineTotalMinorUnits: item.basePriceMinorUnits * quantity,
      };
    }
  }, [item, selectedVariantId, allSelectedModifierOptionIds, quantity]);

  // Handle CTA add to cart
  const handleAddToCart = () => {
    if (!item || !validationResult.isValid || !item.isAvailable) return;

    const signature = generateConfigurationSignature({
      menuItemId: item.id,
      variantId: selectedVariantId,
      selectedModifierOptionIds: allSelectedModifierOptionIds,
      customerNote,
    });

    const draftCartLine: DraftCartLine = {
      menuItemId: item.id,
      variantId: selectedVariantId,
      selectedModifierOptionIds: [...allSelectedModifierOptionIds].sort(),
      customerNote: normalizeCustomerNote(customerNote),
      quantity,
      unitPriceMinorUnits: priceCalculation.unitPriceMinorUnits,
      lineTotalMinorUnits: priceCalculation.lineTotalMinorUnits,
      currency,
      configurationSignature: signature,
    };

    onAddToCart?.(draftCartLine);
    onClose();
  };

  if (!item) return null;

  const safeImageUrl = sanitizeImageUrl(item.imageUrl);
  const conflictingAllergens = (item.allergenTags || []).filter((a) =>
    avoidedAllergens.some((avoided) => avoided.toLowerCase() === a.toLowerCase())
  );

  const restockTime = item.expectedAvailableAtUtc
    ? new Date(item.expectedAvailableAtUtc).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })
    : null;
  const hasPhoto = Boolean(safeImageUrl) && !imageFailed;

  return (
    <BottomSheet
      isOpen={isOpen}
      onClose={onClose}
      title={item.name}
      description={item.shortDescription || 'Ürün bilgileri ve seçenekler'}
    >
      <div className="cw-sheet" data-testid="menu-item-detail-sheet">
        <div data-testid="item-customization-sheet" style={{ display: 'contents' }}>
          <div
            className={`cw-hero${hasPhoto ? ' cw-hero--photo' : ''}`}
            style={{ backgroundColor: getMenuVisual(item.name).background }}
          >
            {hasPhoto ? (
              <img src={safeImageUrl!} alt={item.name} onError={() => setImageFailed(true)} />
            ) : (
              <span aria-hidden="true">{getMenuInitials(item.name)}</span>
            )}
          </div>

          <div className="cw-stack" style={{ gap: 'var(--ro-space-2)' }}>
            <div className="cw-detail-head">
              <h3>{item.name}</h3>
              <span className="ro-figure">{formatCurrency(item.basePriceMinorUnits, currency)}</span>
            </div>
            <p className="cw-muted">
              {item.fullDescription || item.shortDescription || 'Özel reçetesiyle taze hazırlanır.'}
            </p>
          </div>

          {(item.spicyLevel > 0 || (item.dietaryTags || []).length > 0 || (item.allergenTags || []).length > 0) && (
            <div className="cw-item__tags">
              {item.spicyLevel > 0 && (
                <span className="cw-tag">
                  <span className="cw-spicy" aria-hidden="true">
                    <Icon name="flame" size={12} />
                  </span>
                  Acı Seviyesi {item.spicyLevel}
                </span>
              )}
              {(item.dietaryTags || []).map((tag) => (
                <span key={tag} className="cw-tag">
                  {dietaryTagLabel(tag)}
                </span>
              ))}
              {(item.allergenTags || []).map((allergen) => {
                const isConflicting = conflictingAllergens.includes(allergen);
                return isConflicting ? (
                  <span key={allergen} className="cw-tag cw-tag--warn">
                    <Icon name="alert" size={12} />
                    {`${allergenTagLabel(allergen)} içerir`}
                  </span>
                ) : (
                  <span key={allergen} className="cw-tag">
                    {allergenTagLabel(allergen)}
                  </span>
                );
              })}
            </div>
          )}

          {!item.isAvailable && (
            <div className="cw-alert" data-tone="danger" data-testid="item-out-of-stock-alert">
              <Icon name="ban" size={18} />
              <div className="cw-alert__body">
                <span className="cw-alert__title">Bu lezzet şu anda stokta bulunmamaktadır (Tükendi).</span>
                {restockTime && <span>Tahmini tekrar servis: {restockTime}</span>}
              </div>
            </div>
          )}

          {item.variants && item.variants.length > 0 && (
            <VariantSelector
              variants={item.variants}
              selectedVariantId={selectedVariantId}
              onSelectVariant={handleSelectVariant}
              currency={currency}
              error={combinedErrors.variant}
            />
          )}

          {(item.modifierGroups || []).map((group) => (
            <ModifierGroupSection
              key={group.id}
              group={group}
              selectedOptionIds={selectedModifiers[group.id] || []}
              onToggleOption={handleToggleModifierOption}
              currency={currency}
              error={combinedErrors[group.id]}
            />
          ))}

          <QuantitySelector quantity={quantity} onChangeQuantity={setQuantity} min={1} max={99} />

          <CustomerNoteInput note={customerNote} onChangeNote={setCustomerNote} />

          <Button
            type="button"
            variant="ghost"
            size="md"
            onClick={onClose}
            data-testid="close-detail-sheet-btn"
            style={{ alignSelf: 'center' }}
          >
            Kapat
          </Button>

          <PricePreviewBar
            unitPriceMinorUnits={priceCalculation.unitPriceMinorUnits}
            lineTotalMinorUnits={priceCalculation.lineTotalMinorUnits}
            currency={currency}
            quantity={quantity}
            isValid={validationResult.isValid}
            isItemAvailable={item.isAvailable}
            onAddToCart={handleAddToCart}
          />
        </div>
      </div>
    </BottomSheet>
  );
};
