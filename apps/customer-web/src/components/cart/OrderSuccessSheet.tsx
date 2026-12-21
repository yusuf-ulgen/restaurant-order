import React from 'react';
import type { CustomerOrderResponseDto } from '@restaurant-order/contracts';
import { BottomSheet, Button } from '@restaurant-order/ui';
import { formatCurrency } from '../../utils/menuUtils';
import { orderStatusView } from '../../utils/orderStatus';
import { StatusLabel } from '../common/StatusLabel';

export interface OrderSuccessSheetProps {
  isOpen: boolean;
  onClose: () => void;
  order: CustomerOrderResponseDto | null;
  onViewOrders?: () => void;
  onBrowseMenu?: () => void;
}

export const OrderSuccessSheet: React.FC<OrderSuccessSheetProps> = ({
  isOpen,
  onClose,
  order,
  onViewOrders,
  onBrowseMenu,
}) => {
  if (!order) return null;

  const status = orderStatusView(order.status || 'Submitted');

  return (
    <BottomSheet
      isOpen={isOpen}
      onClose={onClose}
      title="Siparişiniz mutfakta"
      description={`Tur #${order.roundNumber} mutfağa iletildi. Hazırlandıkça masanıza gelir.`}
    >
      <div className="cw-sheet" data-testid="order-success-sheet">
        <div className="cw-success" data-testid="order-success-banner">
          <StatusLabel tone={status.tone} data-testid="order-status-badge">
            {status.label}
          </StatusLabel>
          <span className="ro-figure cw-success__round" data-testid="order-round-number">
            Sipariş Turu #{order.roundNumber}
          </span>
        </div>

        <div className="cw-stack" style={{ gap: 'var(--ro-space-2)' }} data-testid="order-success-items-list">
          <h3 className="cw-section-title">Gönderilen ürünler</h3>
          <div className="cw-lines">
            {order.items.map((item) => (
              <div key={item.id} className="cw-line">
                <div className="cw-line__head">
                  <span>
                    <span className="cw-line__name">
                      {item.quantity}x {item.itemName}
                    </span>
                    {item.variantName && <span className="cw-line__sub"> ({item.variantName})</span>}
                  </span>
                  <span style={{ whiteSpace: 'nowrap' }}>{formatCurrency(item.lineTotalMinorUnits, order.currency)}</span>
                </div>
                {item.modifiers.length > 0 && (
                  <div className="cw-line__sub">+ {item.modifiers.map((m) => m.modifierOptionName).join(', ')}</div>
                )}
              </div>
            ))}
          </div>
        </div>

        <div className="cw-totals">
          <div className="cw-totals__grand">
            <span>Toplam tutar</span>
            <span className="ro-figure" data-testid="order-success-total">
              {formatCurrency(order.totalMinorUnits, order.currency)}
            </span>
          </div>
        </div>

        <div className="cw-stack" style={{ gap: 'var(--ro-space-2)' }}>
          {onViewOrders && (
            <Button
              type="button"
              variant="primary"
              size="lg"
              className="cw-block"
              onClick={() => {
                onClose();
                onViewOrders();
              }}
              data-testid="view-orders-history-btn"
            >
              Masa Siparişlerimi Gör
            </Button>
          )}
          <Button
            type="button"
            variant="outline"
            size="lg"
            className="cw-block"
            onClick={() => {
              onClose();
              onBrowseMenu?.();
            }}
            data-testid="return-to-menu-btn"
          >
            Menüye dön
          </Button>
        </div>
      </div>
    </BottomSheet>
  );
};
