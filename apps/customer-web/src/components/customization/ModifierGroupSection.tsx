import React from 'react';
import type { RuntimeModifierGroup } from '@restaurant-order/contracts';
import { formatCurrency } from '../../utils/menuUtils';

export interface ModifierGroupSectionProps {
  group: RuntimeModifierGroup;
  selectedOptionIds: string[];
  onToggleOption: (groupId: string, optionId: string) => void;
  currency: string;
  error?: string;
}

function describeBounds(group: RuntimeModifierGroup): string {
  if (group.minSelections > 0) {
    return group.minSelections === group.maxSelections
      ? `Zorunlu (${group.minSelections} seçim)`
      : `Zorunlu (En az ${group.minSelections}, en fazla ${group.maxSelections} seçim)`;
  }
  return group.maxSelections > 1 ? `İsteğe bağlı (En fazla ${group.maxSelections} seçim)` : 'İsteğe bağlı';
}

function describeDelta(delta: number, currency: string): string {
  if (delta > 0) return `+${formatCurrency(delta, currency)}`;
  if (delta < 0) return `-${formatCurrency(Math.abs(delta), currency)}`;
  return 'Ücretsiz';
}

export const ModifierGroupSection: React.FC<ModifierGroupSectionProps> = ({
  group,
  selectedOptionIds,
  onToggleOption,
  currency,
  error,
}) => {
  const isSingleChoice = group.maxSelections === 1;
  const errorId = `modifier-group-error-${group.id}`;

  return (
    <fieldset
      className="cw-group"
      data-testid={`modifier-group-${group.id}`}
      aria-describedby={error ? errorId : undefined}
    >
      <div className="cw-group__head">
        <legend>{group.name}</legend>
        <span className="cw-group__rule" data-required={group.minSelections > 0}>
          {describeBounds(group)}
        </span>
      </div>

      {error && (
        <div id={errorId} role="alert" className="cw-group__error" data-testid={`modifier-error-${group.id}`}>
          {error}
        </div>
      )}

      <div className="cw-options">
        {(group.options || []).map((option) => {
          const deltaLabel = describeDelta(option.priceDeltaMinorUnits, currency);
          return (
            <label key={option.id} className="cw-option" data-testid={`modifier-option-${option.id}`}>
              <input
                type={isSingleChoice ? 'radio' : 'checkbox'}
                name={`group-${group.id}`}
                value={option.id}
                checked={selectedOptionIds.includes(option.id)}
                onChange={() => onToggleOption(group.id, option.id)}
                aria-label={`${option.name} - ${deltaLabel}`}
              />
              <span className="cw-option__name">{option.name}</span>
              <span className="cw-option__price" data-free={option.priceDeltaMinorUnits === 0}>
                {deltaLabel}
              </span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
};
