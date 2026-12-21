import React, { useMemo } from 'react';
import type { RuntimeMenuReadModel } from '@restaurant-order/contracts';
import { calculateCartFinancialSummary } from '@restaurant-order/contracts';
import { BottomSheet, Button, Icon } from '@restaurant-order/ui';
import { Alert } from '../common/Alert';
import { useCart } from '../../cart/CartContext';
import { verifyCartAgainstRuntimeMenu } from '../../cart/cartValidator';
import { CartItemRow } from './CartItemRow';
import { formatCurrency } from '../../utils/menuUtils';

export interface CartSheetProps {
  isOpen: boolean;
  onClose: () => void;
  runtimeMenu: RuntimeMenuReadModel | null;
  isLoadingMenu?: boolean;
  menuError?: string | null;
  onRetryMenu?: () => void;
  tableInfo?: { tableNumber: string; tableName: string };
  onNavigateToMenu?: () => void;
  onProceedToConfirmation?: () => void;
}

export const CartSheet: React.FC<CartSheetProps> = ({
  isOpen,
  onClose,
  runtimeMenu,
  isLoadingMenu,
  menuError,
  onRetryMenu,
  tableInfo,
  onNavigateToMenu,
  onProceedToConfirmation,
}) => {
  const {
    lines,
    totalItemsCount,
    subtotalMinorUnits,
    currency,
    acceptedPolicyFingerprint,
    requiresReconfirmation,
    updateQuantity,
    removeLine,
    clearCart,
    acceptPriceChanges,
  } = useCart();

  // Validate cart lines against live runtime menu
  const verification = useMemo(() => {
    return verifyCartAgainstRuntimeMenu(lines, runtimeMenu);
  }, [lines, runtimeMenu]);

  const isEmpty = lines.length === 0;

  const currentFinancials = useMemo(() => {
    if (!runtimeMenu || lines.length === 0) return null;
    return calculateCartFinancialSummary(lines, {
      pricesIncludeTax: runtimeMenu.pricesIncludeTax ?? true,
      defaultTaxRateBps: runtimeMenu.defaultTaxRateBps ?? 0,
      isServiceChargeEnabled: runtimeMenu.isServiceChargeEnabled ?? false,
      serviceChargeRateBps: runtimeMenu.serviceChargeRateBps ?? 0,
    });
  }, [lines, runtimeMenu]);

  const isPolicyReconfirmationNeeded =
    !isEmpty &&
    Boolean(runtimeMenu?.pricingPolicyFingerprint) &&
    (acceptedPolicyFingerprint === null ||
      acceptedPolicyFingerprint !== runtimeMenu?.pricingPolicyFingerprint ||
      Boolean(requiresReconfirmation));

  const isMenuMissingOrInvalid = !runtimeMenu || !runtimeMenu.pricingPolicyFingerprint;
  const isOrderBlocked =
    verification.hasBlockingIssues ||
    verification.hasPriceChanges ||
    isPolicyReconfirmationNeeded ||
    Boolean(isLoadingMenu) ||
    Boolean(menuError) ||
    isMenuMissingOrInvalid;

  const canAcceptChanges = !isLoadingMenu && !menuError && Boolean(runtimeMenu?.pricingPolicyFingerprint);

  const handleAcceptPriceChanges = () => {
    if (!runtimeMenu?.pricingPolicyFingerprint || isLoadingMenu || menuError) return;
    const updates = verification.issues
      .filter((i) => i.type === 'price_changed' && i.currentUnitPriceMinorUnits !== undefined)
      .map((i) => ({
        signature: i.lineSignature,
        newUnitPriceMinorUnits: i.currentUnitPriceMinorUnits!,
      }));
    acceptPriceChanges(updates, runtimeMenu.pricingPolicyFingerprint);
  };

  const warningTitle = verification.hasBlockingIssues
    ? 'Menü Güncellemesi Tespit Edildi'
    : isPolicyReconfirmationNeeded && !verification.hasPriceChanges
    ? 'Politika Güncellemesi'
    : 'Fiyat Bilgilendirmesi';
  const warningText = verification.hasBlockingIssues
    ? 'Sepetinizdeki bazı ürünler veya seçenekler değişti ya da tükendi. Siparişi göndermeden önce işaretli satırları düzenleyin.'
    : isPolicyReconfirmationNeeded && !verification.hasPriceChanges
    ? 'Restoranın vergi veya servis ücreti koşulları değişti. Devam etmek için yeni koşulları onaylayın.'
    : 'Sepetinizdeki bazı ürünlerin fiyatları güncellendi. Devam etmek için yeni fiyatları onaylayın.';

  return (
    <BottomSheet
      isOpen={isOpen}
      onClose={onClose}
      title={`Sepetim (${totalItemsCount} ürün)`}
      description={tableInfo ? `Masa ${tableInfo.tableNumber} (${tableInfo.tableName})` : 'Seçtiğiniz ürünleri gözden geçirin'}
    >
      <div className="cw-sheet" data-testid="customer-cart-sheet">
        {menuError && (
          <Alert tone="danger" role="alert" title="Menü güncellenemedi" data-testid="cart-menu-error-alert">
            <span>{menuError}</span>
            {onRetryMenu && (
              <div className="cw-alert__actions">
                <Button type="button" variant="outline" size="sm" onClick={onRetryMenu} data-testid="cart-menu-retry-btn">
                  Tekrar Dene
                </Button>
              </div>
            )}
          </Alert>
        )}

        {(verification.issues.length > 0 || isPolicyReconfirmationNeeded) && (
          <Alert
            tone={verification.hasBlockingIssues ? 'danger' : 'warning'}
            role="alert"
            title={warningTitle}
            data-testid="cart-staleness-warning"
          >
            <span>{warningText}</span>
            {isPolicyReconfirmationNeeded && !verification.hasBlockingIssues && runtimeMenu && (
              <div className="cw-alert__detail" data-testid="policy-change-breakdown">
                <span>
                  KDV {runtimeMenu.defaultTaxRateBps > 0 ? `%${runtimeMenu.defaultTaxRateBps / 100}` : '%0'},{' '}
                  {runtimeMenu.pricesIncludeTax ? 'fiyatlara dahil' : 'fiyatlara hariç'}
                </span>
                {runtimeMenu.isServiceChargeEnabled && runtimeMenu.serviceChargeRateBps > 0 && (
                  <span>Servis Ücreti %{runtimeMenu.serviceChargeRateBps / 100}</span>
                )}
                {currentFinancials && (
                  <span>
                    Güncel tahmini toplam <strong>{formatCurrency(currentFinancials.grandTotalMinorUnits, currency)}</strong>
                  </span>
                )}
              </div>
            )}
            {verification.hasPriceChanges && (
              <div className="cw-alert__detail">
                {verification.issues
                  .filter((i) => i.type === 'price_changed')
                  .map((i) => (
                    <span key={i.lineSignature}>
                      {i.message}{' '}
                      <strong>
                        {i.previousUnitPriceMinorUnits !== undefined &&
                          formatCurrency(i.previousUnitPriceMinorUnits, currency)}{' '}
                        →{' '}
                        {i.currentUnitPriceMinorUnits !== undefined &&
                          formatCurrency(i.currentUnitPriceMinorUnits, currency)}
                      </strong>
                    </span>
                  ))}
              </div>
            )}
            {(verification.hasPriceChanges || isPolicyReconfirmationNeeded) && canAcceptChanges && (
              <div className="cw-alert__actions">
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  onClick={handleAcceptPriceChanges}
                  data-testid="accept-price-changes-btn"
                  style={{ minHeight: '44px' }}
                >
                  {isPolicyReconfirmationNeeded && !verification.hasPriceChanges
                    ? 'Yeni Koşulları Kabul Et'
                    : 'Yeni Fiyatları Kabul Et'}
                </Button>
              </div>
            )}
          </Alert>
        )}

        <div className="cw-lines" data-testid="cart-items-scroll-container">
          {isEmpty ? (
            <div className="cw-empty" data-testid="cart-empty-state">
              <span className="cw-empty__icon" aria-hidden="true">
                <Icon name="cart" size={26} />
              </span>
              <h3>Sepetiniz Henüz Boş</h3>
              <p className="cw-muted">Menüden bir ürün seçin, burada toplanır.</p>
              <Button
                type="button"
                variant="primary"
                size="lg"
                onClick={() => {
                  onClose();
                  onNavigateToMenu?.();
                }}
                data-testid="cart-browse-menu-btn"
              >
                Menüyü İncele
              </Button>
            </div>
          ) : (
            lines.map((line) => (
              <CartItemRow
                key={line.configurationSignature}
                line={line}
                runtimeMenu={runtimeMenu}
                issue={verification.issues.find((i) => i.lineSignature === line.configurationSignature)}
                onUpdateQuantity={updateQuantity}
                onRemoveLine={removeLine}
                currency={currency}
              />
            ))
          )}
        </div>

        {!isEmpty && (
          <div className="cw-totals" data-testid="cart-summary-footer">
            <div className="cw-totals__grand">
              <span>Ara toplam</span>
              <span className="ro-figure" data-testid="cart-subtotal-display">
                {formatCurrency(subtotalMinorUnits, currency)}
              </span>
            </div>
            <div className="cw-totals__row">
              <span>Vergi ve servis ücreti onay adımında gösterilir.</span>
              <button
                type="button"
                className="cw-text-btn cw-text-btn--quiet"
                onClick={clearCart}
                data-testid="clear-entire-cart-btn"
              >
                Tüm Sepeti Temizle
              </button>
            </div>
            <Button
              type="button"
              variant="primary"
              size="lg"
              className="cw-cta"
              disabled={isOrderBlocked}
              aria-disabled={isOrderBlocked}
              onClick={() => onProceedToConfirmation?.()}
              data-testid="submit-order-cta-btn"
              style={{ marginTop: 'var(--ro-space-3)' }}
            >
              <span>Siparişi Onayla</span>
              <span className="ro-figure">{formatCurrency(subtotalMinorUnits, currency)}</span>
            </Button>
          </div>
        )}
      </div>
    </BottomSheet>
  );
};
