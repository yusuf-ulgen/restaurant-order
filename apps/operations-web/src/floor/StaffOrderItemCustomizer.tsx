import React, { useState, useMemo } from 'react';
import {
  RuntimeMenuItem,
  RuntimeMenuReadModel,
  calculateItemPrice,
  validateCustomization,
  normalizeCustomerNote,
  CUSTOMER_NOTE_MAX_LENGTH,
} from '@restaurant-order/contracts';
import { Button, Icon } from '@restaurant-order/ui';
import { StaffDraftLine, StaffDraftSelectedModifier } from './staffOrderDraftStorage';

export interface StaffOrderItemCustomizerProps {
  item: RuntimeMenuItem;
  runtimeMenu: RuntimeMenuReadModel;
  initialLine?: StaffDraftLine | null;
  onSave: (line: StaffDraftLine) => void;
  onCancel: () => void;
}

export const StaffOrderItemCustomizer: React.FC<StaffOrderItemCustomizerProps> = ({
  item,
  initialLine,
  onSave,
  onCancel,
}) => {
  // 1. Initial variant
  const [selectedVariantId, setSelectedVariantId] = useState<string | null>(() => {
    if (initialLine?.variantId) return initialLine.variantId;
    if (item.variants && item.variants.length > 0) {
      const defaultVariant = item.variants.find((v) => v.isDefault && v.isAvailable) ||
        item.variants.find((v) => v.isAvailable);
      return defaultVariant ? defaultVariant.id : (item.variants[0]?.id || null);
    }
    return null;
  });

  // 2. Initial modifiers (grouped by group id)
  const [selectedModifiers, setSelectedModifiers] = useState<Record<string, string[]>>(() => {
    if (initialLine?.selectedModifiers) {
      const grouped: Record<string, string[]> = {};
      for (const sm of initialLine.selectedModifiers) {
        if (!grouped[sm.modifierGroupId]) grouped[sm.modifierGroupId] = [];
        const list = grouped[sm.modifierGroupId];
        if (list) list.push(sm.modifierOptionId);
      }
      return grouped;
    }
    const initial: Record<string, string[]> = {};
    for (const group of item.modifierGroups || []) {
      const defaultOptions = (group.options || []).filter((o) => o.isDefault).map((o) => o.id);
      if (defaultOptions.length > 0) {
        initial[group.id] = defaultOptions.slice(0, group.maxSelections);
      }
    }
    return initial;
  });

  // 3. Quantity
  const [quantity, setQuantity] = useState<number>(initialLine?.quantity || 1);

  // 4. Customer note
  const [customerNote, setCustomerNote] = useState<string>(initialLine?.customerNote || '');

  // 5. Validation error state
  const [validationErrors, setValidationErrors] = useState<Record<string, string>>({});

  // Flattened selected modifier option IDs
  const flattenedSelectedOptionIds = useMemo(() => {
    return Object.values(selectedModifiers).flat();
  }, [selectedModifiers]);

  // Dynamic price calculation using authoritative contracts helper
  const priceResult = useMemo(() => {
    try {
      return calculateItemPrice({
        item,
        selectedVariantId,
        selectedModifierOptionIds: flattenedSelectedOptionIds,
        quantity,
      });
    } catch {
      return {
        unitPriceMinorUnits: item.basePriceMinorUnits,
        lineTotalMinorUnits: item.basePriceMinorUnits * quantity,
      };
    }
  }, [item, selectedVariantId, flattenedSelectedOptionIds, quantity]);

  const handleToggleModifier = (groupId: string, optionId: string, maxSelections: number) => {
    setSelectedModifiers((prev) => {
      const current = prev[groupId] || [];
      const exists = current.includes(optionId);
      if (exists) {
        return {
          ...prev,
          [groupId]: current.filter((id) => id !== optionId),
        };
      }
      if (maxSelections === 1) {
        return {
          ...prev,
          [groupId]: [optionId],
        };
      }
      if (current.length >= maxSelections) {
        return prev;
      }
      return {
        ...prev,
        [groupId]: [...current, optionId],
      };
    });
  };

  const handleSave = () => {
    const validation = validateCustomization({
      item,
      selectedVariantId,
      selectedModifiers,
    });

    if (!validation.isValid) {
      setValidationErrors(validation.errors);
      return;
    }

    const selectedVariant = (item.variants || []).find((v) => v.id === selectedVariantId);

    const detailedModifiers: StaffDraftSelectedModifier[] = [];
    for (const group of item.modifierGroups || []) {
      const selectedIds = selectedModifiers[group.id] || [];
      for (const optId of selectedIds) {
        const opt = (group.options || []).find((o) => o.id === optId);
        if (opt) {
          detailedModifiers.push({
            modifierGroupId: group.id,
            modifierOptionId: opt.id,
            name: `${group.name}: ${opt.name}`,
            priceDeltaMinorUnits: opt.priceDeltaMinorUnits,
          });
        }
      }
    }

    const cleanedNote = normalizeCustomerNote(customerNote);

    const line: StaffDraftLine = {
      id: initialLine?.id || `draft-line-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      menuItemId: item.id,
      itemName: item.name,
      variantId: selectedVariantId,
      variantName: selectedVariant ? selectedVariant.name : null,
      selectedModifierOptionIds: flattenedSelectedOptionIds,
      selectedModifiers: detailedModifiers,
      quantity,
      customerNote: cleanedNote,
      unitPriceMinorUnits: priceResult.unitPriceMinorUnits,
      lineTotalMinorUnits: priceResult.lineTotalMinorUnits,
    };

    onSave(line);
  };

  const money = (minor: number) => `₺${(minor / 100).toFixed(2)}`;

  return (
    <div role="dialog" aria-labelledby="item-customizer-title" aria-modal="true" className="ops-backdrop ops-backdrop--bottom">
      <div className="ops-panel ops-panel--bottom">
        <div className="ops-panel__header">
          <div style={{ minWidth: 0 }}>
            <h3 id="item-customizer-title" className="ops-panel__title">{item.name}</h3>
            <p className="ops-panel__meta">Birim fiyat {money(priceResult.unitPriceMinorUnits)}</p>
          </div>
          <button type="button" onClick={onCancel} aria-label="Kapat" className="ops-close">
            <Icon name="close" size={22} />
          </button>
        </div>

        <div className="ops-panel__body">
          {item.variants && item.variants.length > 0 && (
            <div className="ops-option-group" role="group" aria-labelledby="variant-group-title">
              <div className="ops-option-group__head">
                <span id="variant-group-title" className="ops-label">Porsiyon</span>
              </div>
              <div className="ops-variants">
                {item.variants.map((v) => {
                  const isSelected = selectedVariantId === v.id;
                  return (
                    <button
                      key={v.id}
                      type="button"
                      className="ops-variant"
                      aria-pressed={isSelected}
                      disabled={!v.isAvailable}
                      onClick={() => {
                        setSelectedVariantId(v.id);
                        setValidationErrors((prev) => ({ ...prev, variant: '' }));
                      }}
                    >
                      <strong>{v.name}</strong>
                      <span>
                        {money(v.absolutePriceMinorUnits)}
                        {!v.isAvailable && ' (Tükendi)'}
                      </span>
                    </button>
                  );
                })}
              </div>
              {validationErrors.variant && <p className="ops-field-error">{validationErrors.variant}</p>}
            </div>
          )}

          {(item.modifierGroups || []).map((group) => {
            const currentSelected = selectedModifiers[group.id] || [];
            const isSingle = group.maxSelections === 1;
            const error = validationErrors[group.id];
            const isRequired = group.minSelections > 0;

            return (
              <fieldset key={group.id} className="ops-option-group">
                <legend className="ops-option-group__head" style={{ width: '100%' }}>
                  <span className="ops-label">{group.name}</span>
                  <span className="ops-option-group__rule" data-required={isRequired}>
                    {isRequired
                      ? `Zorunlu, ${group.minSelections === group.maxSelections ? group.minSelections : `${group.minSelections}–${group.maxSelections}`} seçim`
                      : `İsteğe bağlı, en çok ${group.maxSelections}`}
                  </span>
                </legend>
                {(group.options || []).map((opt) => (
                  <label key={opt.id} className="ops-option">
                    <span>
                      <input
                        type={isSingle ? 'radio' : 'checkbox'}
                        name={`modifier-group-${group.id}`}
                        checked={currentSelected.includes(opt.id)}
                        onChange={() => handleToggleModifier(group.id, opt.id, group.maxSelections)}
                      />
                      {opt.name}
                    </span>
                    {opt.priceDeltaMinorUnits > 0 && (
                      <span className="ops-muted" style={{ fontVariantNumeric: 'tabular-nums' }}>+{money(opt.priceDeltaMinorUnits)}</span>
                    )}
                  </label>
                ))}
                {error && <p className="ops-field-error">{error}</p>}
              </fieldset>
            );
          })}

          <div className="ops-field">
            <label htmlFor="customer-note-input" className="ops-label">
              Mutfağa not (isteğe bağlı)
            </label>
            <input
              id="customer-note-input"
              type="text"
              className="ops-input"
              maxLength={CUSTOMER_NOTE_MAX_LENGTH}
              value={customerNote}
              onChange={(e) => setCustomerNote(e.target.value)}
              placeholder="Örn: Az tuzlu, sosu ayrı olsun..."
            />
          </div>

          <div className="ops-section__head">
            <span className="ops-label">Adet</span>
            <div className="ops-stepper">
              <button
                type="button"
                disabled={quantity <= 1}
                onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                aria-label="Adet Azalt"
              >
                <Icon name="minus" size={20} />
              </button>
              <output className="ro-figure" aria-live="polite">{quantity}</output>
              <button
                type="button"
                disabled={quantity >= 99}
                onClick={() => setQuantity((q) => Math.min(99, q + 1))}
                aria-label="Adet Artır"
              >
                <Icon name="plus" size={20} />
              </button>
            </div>
          </div>
        </div>

        <div className="ops-panel__footer">
          <Button type="button" variant="outline" onClick={onCancel} style={{ flex: 1 }}>
            Vazgeç
          </Button>
          <Button type="button" variant="primary" onClick={handleSave} style={{ flex: 2 }}>
            {initialLine ? 'Güncelle' : 'Sepete Ekle'} ({money(priceResult.lineTotalMinorUnits)})
          </Button>
        </div>
      </div>
    </div>
  );
};
