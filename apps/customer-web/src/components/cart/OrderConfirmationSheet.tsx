import React, { useState, useRef, useEffect, useMemo } from 'react';
import {
  calculateCartFinancialSummary,
  computeOrderPayloadSignature,
  type RuntimeMenuReadModel,
  type CustomerOrderResponseDto,
  type CreateCustomerOrderRequest,
  type CustomerOrderItemRequest,
  type CustomerSelectedModifierRequest,
} from '@restaurant-order/contracts';
import { BottomSheet, Button } from '@restaurant-order/ui';
import { Alert } from '../common/Alert';
import { useCart } from '../../cart/CartContext';
import { formatCurrency } from '../../utils/menuUtils';
import { customerOrderApi, CustomerOrderApiError } from '../../api/customerOrderApi';
import { resolveCartItemDisplay } from './CartItemRow';
import { findModifierGroupId } from '../../utils/customizationUtils';
import { getOrCreateOrderAttempt } from '../../cart/orderAttemptStorage';

export interface OrderConfirmationSheetProps {
  isOpen: boolean;
  onClose: () => void;
  tableInfo?: { tableNumber: string; tableName: string };
  runtimeMenu: RuntimeMenuReadModel | null;
  onOrderSuccess: (order: CustomerOrderResponseDto) => void;
  onSessionExpired?: () => void;
  onResolvePriceConflict?: () => void;
}

export const OrderConfirmationSheet: React.FC<OrderConfirmationSheetProps> = ({
  isOpen,
  onClose,
  tableInfo,
  runtimeMenu,
  onOrderSuccess,
  onSessionExpired,
  onResolvePriceConflict,
}) => {
  const { sessionId, lines, currency, clearCart, acceptedPolicyFingerprint, requiresReconfirmation, requireReconfirmation } = useCart();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [affectedItemId, setAffectedItemId] = useState<string | null>(null);

  const effectiveFingerprint = acceptedPolicyFingerprint || runtimeMenu?.pricingPolicyFingerprint || '';
  const isReconfirmationNeeded =
    !runtimeMenu?.pricingPolicyFingerprint ||
    (acceptedPolicyFingerprint !== null && acceptedPolicyFingerprint !== runtimeMenu.pricingPolicyFingerprint) ||
    Boolean(requiresReconfirmation);

  // Financial summary based on branch pricing policy and live runtime menu
  const pricingPolicy = useMemo(() => ({
    pricesIncludeTax: runtimeMenu?.pricesIncludeTax ?? true,
    defaultTaxRateBps: runtimeMenu?.defaultTaxRateBps ?? 0,
    isServiceChargeEnabled: runtimeMenu?.isServiceChargeEnabled ?? false,
    serviceChargeRateBps: runtimeMenu?.serviceChargeRateBps ?? 0,
  }), [runtimeMenu]);

  const financials = useMemo(() => calculateCartFinancialSummary(lines, pricingPolicy), [lines, pricingPolicy]);

  const itemsForSignatureAndRequest: CustomerOrderItemRequest[] = useMemo(() => {
    return lines.map((line) => {
      const selectedMods: CustomerSelectedModifierRequest[] = [];
      line.selectedModifierOptionIds.forEach((optId) => {
        const grpId = findModifierGroupId(optId, line.menuItemId, runtimeMenu) || optId;
        selectedMods.push({
          modifierGroupId: grpId,
          modifierOptionId: optId,
        });
      });

      return {
        menuItemId: line.menuItemId,
        itemVariantId: line.variantId || null,
        quantity: line.quantity,
        customerNote: line.customerNote || null,
        selectedModifiers: selectedMods.length > 0 ? selectedMods : null,
        clientExpectedUnitPriceMinorUnits: line.unitPriceMinorUnits,
      };
    });
  }, [lines, runtimeMenu]);

  // Idempotency key tracking: stable across retries of the SAME payload
  const payloadSignature = useMemo(() => {
    const signatureItems = itemsForSignatureAndRequest.map((item) => ({
      menuItemId: item.menuItemId,
      itemVariantId: item.itemVariantId,
      quantity: item.quantity,
      customerNote: item.customerNote,
      clientExpectedUnitPriceMinorUnits: item.clientExpectedUnitPriceMinorUnits ?? 0,
      selectedModifiers: item.selectedModifiers || [],
    }));

    return computeOrderPayloadSignature({
      clientPricingPolicyFingerprint: effectiveFingerprint,
      clientExpectedTotalMinorUnits: financials.grandTotalMinorUnits,
      items: signatureItems,
    });
  }, [itemsForSignatureAndRequest, effectiveFingerprint, financials.grandTotalMinorUnits]);

  const alertRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (errorMessage && alertRef.current) {
      alertRef.current.focus();
    }
  }, [errorMessage]);

  const handleSubmitOrder = async () => {
    if (isSubmitting || lines.length === 0) return;

    if (!runtimeMenu?.pricingPolicyFingerprint) {
      setErrorMessage('Menü fiyatlandırma politikası doğrulanamadı. Lütfen menüyü yenileyiniz.');
      return;
    }

    if (isReconfirmationNeeded) {
      setErrorMessage('Fiyatlandırma koşullarında değişiklik tespit edildi. Lütfen sepetinize dönerek yeni koşulları onaylayınız.');
      return;
    }

    setIsSubmitting(true);
    setErrorMessage(null);
    setErrorCode(null);
    setAffectedItemId(null);

    const request: CreateCustomerOrderRequest = {
      items: itemsForSignatureAndRequest,
      clientPricingPolicyFingerprint: effectiveFingerprint,
      clientExpectedTotalMinorUnits: financials.grandTotalMinorUnits,
    };

    try {
      const idempotencyKey = getOrCreateOrderAttempt(sessionId, payloadSignature);
      const order = await customerOrderApi.submitOrder(request, idempotencyKey);
      clearCart();
      setIsSubmitting(false);
      onClose();
      onOrderSuccess(order);
    } catch (err: unknown) {
      setIsSubmitting(false);
      if (err instanceof CustomerOrderApiError) {
        setErrorMessage(err.userMessage);
        setErrorCode(err.errorCode);
        if (err.affectedMenuItemId) {
          setAffectedItemId(err.affectedMenuItemId);
        }
        if (
          err.errorCode === 'ORDER_PRICE_CHANGED' ||
          err.errorCode === 'ORDER_PRICING_POLICY_CHANGED' ||
          err.errorCode === 'ORDER_TOTAL_CHANGED'
        ) {
          requireReconfirmation(err.errorCode);
        }
        if (err.errorCode === 'SESSION_NOT_ACTIVE') {
          setTimeout(() => {
            onSessionExpired?.();
          }, 2500);
        }
      } else {
        setErrorMessage('Sipariş iletilemedi. Lütfen bağlantınızı kontrol edip tekrar deneyiniz.');
      }
    }
  };

  const errorTitle =
    errorCode === 'ORDER_PRICE_CHANGED'
      ? 'Fiyat Değişikliği'
      : errorCode === 'ORDER_PRICING_POLICY_CHANGED'
      ? 'Politika Değişikliği'
      : errorCode === 'ORDER_TOTAL_CHANGED'
      ? 'Toplam Değişikliği'
      : errorCode === 'ITEM_OUT_OF_STOCK'
      ? 'Ürün Tükendi'
      : errorCode === 'ORDER_TAKING_DISABLED'
      ? 'Sipariş Alımı Kapalı'
      : 'Sipariş Gönderilemedi';
  const isPriceConflict =
    errorCode === 'ORDER_PRICE_CHANGED' || errorCode === 'ORDER_PRICING_POLICY_CHANGED' || errorCode === 'ORDER_TOTAL_CHANGED';
  const isSubmitDisabled = isSubmitting || lines.length === 0 || errorCode === 'ORDER_TAKING_DISABLED';

  return (
    <BottomSheet
      isOpen={isOpen}
      onClose={() => {
        if (!isSubmitting) onClose();
      }}
      title="Siparişi Onayla"
      description={tableInfo ? `Masa ${tableInfo.tableNumber} (${tableInfo.tableName})` : 'Sipariş detaylarınızı kontrol edin'}
    >
      <div className="cw-sheet" data-testid="order-confirmation-sheet">
        {errorMessage && (
          <Alert ref={alertRef} tabIndex={-1} role="alert" tone="danger" title={errorTitle} data-testid="order-submit-error-alert">
            <span>{errorMessage}</span>
            {isPriceConflict && (
              <div className="cw-alert__actions">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    onClose();
                    onResolvePriceConflict?.();
                  }}
                  data-testid="resolve-price-change-btn"
                  style={{ minHeight: '44px' }}
                >
                  Sepete Dön ve Fiyatları Güncelle
                </Button>
              </div>
            )}
          </Alert>
        )}

        <div className="cw-lines" data-testid="order-confirmation-items-list">
          {lines.map((line) => {
            const display = resolveCartItemDisplay(line, runtimeMenu);
            return (
              <div
                key={line.configurationSignature}
                className="cw-line"
                data-blocked={affectedItemId === line.menuItemId}
                data-testid={`confirmation-item-${line.menuItemId}`}
              >
                <div className="cw-line__head">
                  <span className="cw-line__name">
                    {line.quantity}x {display.itemName}
                  </span>
                  <span className="ro-figure cw-line__price">{formatCurrency(line.lineTotalMinorUnits, currency)}</span>
                </div>
                {display.variantName && <div className="cw-line__sub">Porsiyon: {display.variantName}</div>}
                {display.modifierOptionNames.length > 0 && (
                  <div className="cw-line__sub">{display.modifierOptionNames.join(', ')}</div>
                )}
                {line.customerNote && <div className="cw-line__note">Not: {line.customerNote}</div>}
              </div>
            );
          })}
        </div>

        <div className="cw-totals" data-testid="order-financial-breakdown">
          <div className="cw-totals__row">
            <span>Vergi öncesi ara toplam</span>
            <span data-testid="confirmation-net-subtotal">{formatCurrency(financials.netSubtotalMinorUnits, currency)}</span>
          </div>
          <div className="cw-totals__row">
            <span data-testid="confirmation-tax-label">
              KDV {pricingPolicy.defaultTaxRateBps > 0 ? `(%${pricingPolicy.defaultTaxRateBps / 100})` : ''} ({pricingPolicy.pricesIncludeTax ? 'Fiyatlara Dahildir' : 'Fiyatlara Hariçtir'})
            </span>
            <span data-testid="confirmation-tax-amount">{formatCurrency(financials.taxMinorUnits, currency)}</span>
          </div>
          {pricingPolicy.isServiceChargeEnabled &&
            (pricingPolicy.serviceChargeRateBps > 0 || financials.serviceChargeMinorUnits > 0) && (
              <div className="cw-totals__row">
                <span data-testid="confirmation-service-label">
                  Servis Ücreti {pricingPolicy.serviceChargeRateBps > 0 ? `(%${pricingPolicy.serviceChargeRateBps / 100})` : ''}
                </span>
                <span data-testid="confirmation-service-charge">
                  {formatCurrency(financials.serviceChargeMinorUnits, currency)}
                </span>
              </div>
            )}
          <div className="cw-totals__grand">
            <span>Genel toplam</span>
            <span className="ro-figure" data-testid="confirmation-total-price">
              {formatCurrency(financials.grandTotalMinorUnits, currency)}
            </span>
          </div>
        </div>

        <div className="cw-actions">
          <Button
            type="button"
            variant="outline"
            size="lg"
            disabled={isSubmitting}
            onClick={onClose}
            data-testid="order-cancel-back-btn"
          >
            Geri Dön
          </Button>
          <Button
            type="button"
            variant="primary"
            size="lg"
            disabled={isSubmitDisabled}
            aria-disabled={isSubmitDisabled}
            onClick={handleSubmitOrder}
            data-testid="confirm-and-submit-order-btn"
            style={{ flex: 1 }}
          >
            {isSubmitting ? 'İletiliyor...' : 'Siparişi Gönder'}
          </Button>
        </div>
      </div>
    </BottomSheet>
  );
};
