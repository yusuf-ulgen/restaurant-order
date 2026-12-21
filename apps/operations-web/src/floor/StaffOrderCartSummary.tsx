import React from 'react';
import { RuntimeMenuReadModel } from '@restaurant-order/contracts';
import { Button, Icon } from '@restaurant-order/ui';
import { StaffDraftLine, calculateStaffOrderFinancials } from './staffOrderDraftStorage';

export interface StaffOrderCartSummaryProps {
  lines: StaffDraftLine[];
  runtimeMenu: RuntimeMenuReadModel;
  onEditLine: (line: StaffDraftLine) => void;
  onRemoveLine: (lineId: string) => void;
  onClearCart: () => void;
  onSubmitOrder: () => void;
  isSubmitting: boolean;
  errorMessage?: string | null;
}

export const StaffOrderCartSummary: React.FC<StaffOrderCartSummaryProps> = ({
  lines,
  runtimeMenu,
  onEditLine,
  onRemoveLine,
  onClearCart,
  onSubmitOrder,
  isSubmitting,
  errorMessage,
}) => {
  // Telefonda sepet alt kenarda ince bir özet çubuğudur; satırlar istenince açılır.
  // Tablet ve üstünde yan sütunda her zaman açıktır (düğme CSS ile gizlenir).
  const [isExpanded, setIsExpanded] = React.useState(false);
  const linesId = React.useId();

  // Pure authoritative financial calculation matching storage & submission exactly
  const totals = React.useMemo(() => {
    return calculateStaffOrderFinancials(lines, runtimeMenu);
  }, [lines, runtimeMenu]);

  const money = (minor: number) => `₺${(minor / 100).toFixed(2)}`;

  if (lines.length === 0) {
    return <div className="ops-cart ops-cart--empty">Sepet boş. Menüden bir ürüne dokunarak siparişe ekleyin.</div>;
  }

  return (
    <div className="ops-cart" data-expanded={isExpanded}>
      <div className="ops-section__head ops-cart__head">
        <h3 className="ops-section__title" style={{ fontSize: 'var(--ro-font-size-md)' }}>
          Sipariş Taslağı ({lines.reduce((s, l) => s + l.quantity, 0)} Kalem)
        </h3>
        <button
          type="button"
          className="ops-text-btn ops-cart__toggle"
          aria-expanded={isExpanded}
          aria-controls={linesId}
          onClick={() => setIsExpanded((v) => !v)}
        >
          <Icon name="chevronDown" size={16} />
          {isExpanded ? 'Satırları gizle' : 'Satırları göster'}
        </button>
        <button type="button" className="ops-text-btn ops-text-btn--danger ops-cart__clear" disabled={isSubmitting} onClick={onClearCart}>
          <Icon name="trash" size={16} />
          Taslağı temizle
        </button>
      </div>

      <ul id={linesId} className="ops-cart__lines">
        {lines.map((line) => (
          <li key={line.id} className="ops-cart__line">
            <div style={{ minWidth: 0, overflowWrap: 'anywhere' }}>
              <div style={{ fontWeight: 'var(--ro-font-weight-semibold)' }}>
                {line.quantity}x {line.itemName}
                {line.variantName && ` (${line.variantName})`}
              </div>
              {line.selectedModifiers.length > 0 && (
                <div className="ops-cart__mods">{line.selectedModifiers.map((m) => m.name).join(', ')}</div>
              )}
              {line.customerNote && (
                <div className="ops-cart__note">
                  <Icon name="alert" size={12} />
                  Not: {line.customerNote}
                </div>
              )}
            </div>
            <div className="ops-cart__side">
              <span style={{ fontWeight: 'var(--ro-font-weight-semibold)', fontVariantNumeric: 'tabular-nums' }}>{money(line.lineTotalMinorUnits)}</span>
              <span>
                <button type="button" className="ops-text-btn" disabled={isSubmitting} onClick={() => onEditLine(line)}>
                  Düzenle
                </button>
                <button
                  type="button"
                  className="ops-text-btn ops-text-btn--danger"
                  disabled={isSubmitting}
                  onClick={() => onRemoveLine(line.id)}
                  aria-label={`${line.itemName} satırını sil`}
                >
                  Sil
                </button>
              </span>
            </div>
          </li>
        ))}
      </ul>

      <div className="ops-rows ops-cart__totals">
        <div className="ops-row">
          <span>Ara toplam (net)</span>
          <span>{money(totals.netSubtotalMinorUnits)}</span>
        </div>
        <div className="ops-row">
          <span>KDV</span>
          <span>{money(totals.taxMinorUnits)}</span>
        </div>
        {totals.serviceChargeMinorUnits > 0 && (
          <div className="ops-row">
            <span>Servis ücreti</span>
            <span>{money(totals.serviceChargeMinorUnits)}</span>
          </div>
        )}
      </div>

      {errorMessage && (
        <div role="alert" className="ops-note ops-note--danger">
          <Icon name="alert" size={18} />
          <p className="ops-note__text">{errorMessage}</p>
        </div>
      )}

      <Button
        type="button"
        variant="primary"
        size="lg"
        disabled={isSubmitting || lines.length === 0}
        onClick={onSubmitOrder}
        style={{ width: '100%', minHeight: '56px' }}
      >
        {isSubmitting ? 'Sipariş iletiliyor…' : `Siparişi Onayla ve Gönder (${money(totals.grandTotalMinorUnits)})`}
      </Button>
    </div>
  );
};
