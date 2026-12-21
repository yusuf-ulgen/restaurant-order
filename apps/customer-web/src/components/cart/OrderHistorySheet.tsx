import React, { useState, useEffect, useCallback } from 'react';
import type { CustomerOrderResponseDto } from '@restaurant-order/contracts';
import { BottomSheet, Button, Icon } from '@restaurant-order/ui';
import { orderStatusView } from '../../utils/orderStatus';
import { StatusLabel } from '../common/StatusLabel';
import { Alert } from '../common/Alert';
import { customerOrderApi } from '../../api/customerOrderApi';
import { formatCurrency } from '../../utils/menuUtils';

export interface OrderHistorySheetProps {
  isOpen: boolean;
  onClose: () => void;
  tableInfo?: { tableNumber: string; tableName: string };
  onSessionExpired?: () => void;
  refreshKey?: number;
}

export const OrderHistorySheet: React.FC<OrderHistorySheetProps> = ({
  isOpen,
  onClose,
  tableInfo,
  onSessionExpired,
  refreshKey,
}) => {
  const [orders, setOrders] = useState<CustomerOrderResponseDto[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const fetchOrders = useCallback(async () => {
    setIsLoading(true);
    setErrorMessage(null);
    try {
      const data = await customerOrderApi.getOrders();
      // Sort by roundNumber descending (latest first)
      setOrders([...data].sort((a, b) => b.roundNumber - a.roundNumber));
    } catch (err: unknown) {
      setErrorMessage('Sipariş geçmişi yüklenemedi. Lütfen tekrar deneyiniz.');
      if (err instanceof Error && 'status' in err && (err as { status: number }).status === 401) {
        onSessionExpired?.();
      }
    } finally {
      setIsLoading(false);
    }
  }, [onSessionExpired]);

  useEffect(() => {
    if (isOpen) {
      fetchOrders();
    }
  }, [isOpen, fetchOrders, refreshKey]);

  const formatTime = (isoString: string) => {
    try {
      const date = new Date(isoString);
      return date.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
    } catch {
      return '';
    }
  };

  return (
    <BottomSheet
      isOpen={isOpen}
      onClose={onClose}
      title="Masa Siparişleri"
      description={tableInfo ? `Masa ${tableInfo.tableNumber} (${tableInfo.tableName})` : 'Bu masada verilen tüm siparişler'}
    >
      <div className="cw-sheet" style={{ gap: 'var(--ro-space-4)' }} data-testid="order-history-sheet">
        <div className="cw-toolbar">
          <span>{orders.length} sipariş turu</span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="cw-icon-btn"
            onClick={fetchOrders}
            disabled={isLoading}
            data-testid="refresh-orders-btn"
            style={{ minHeight: '44px' }}
          >
            {isLoading ? (
              'Yenileniyor...'
            ) : (
              <>
                <Icon name="refresh" size={16} />
                Yenile
              </>
            )}
          </Button>
        </div>

        {errorMessage && (
          <Alert tone="danger" role="alert" data-testid="order-history-error-alert">
            {errorMessage}
          </Alert>
        )}

        <div className="cw-stack" style={{ gap: 'var(--ro-space-3)' }} data-testid="order-history-items-container">
          {orders.length === 0 && !isLoading ? (
            <div className="cw-empty" data-testid="order-history-empty">
              <span className="cw-empty__icon" aria-hidden="true">
                <Icon name="receipt" size={26} />
              </span>
              <p className="cw-muted">Bu masada henüz verilmiş bir sipariş bulunmamaktadır.</p>
            </div>
          ) : (
            orders.map((order) => {
              const status = orderStatusView(order.status);
              const timeStr = formatTime(order.createdAtUtc);
              return (
                <article key={order.id} className="cw-round" data-testid={`order-history-card-round-${order.roundNumber}`}>
                  <div className="cw-round__head">
                    <div className="cw-round__title">
                      <span>Sipariş Turu #{order.roundNumber}</span>
                      {timeStr && <time className="cw-round__time">{timeStr}</time>}
                    </div>
                    <StatusLabel tone={status.tone} data-testid={`order-status-badge-${order.roundNumber}`}>
                      {status.label}
                    </StatusLabel>
                  </div>
                  <div className="cw-round__items">
                    {order.items.map((item) => (
                      <div key={item.id}>
                        <span>
                          {item.quantity}x {item.itemName}
                          {item.variantName ? ` (${item.variantName})` : ''}
                        </span>
                        <span style={{ whiteSpace: 'nowrap' }}>
                          {formatCurrency(item.lineTotalMinorUnits, order.currency)}
                        </span>
                      </div>
                    ))}
                  </div>
                  <div className="cw-round__total">
                    <span>Tur toplamı</span>
                    <span className="ro-figure">{formatCurrency(order.totalMinorUnits, order.currency)}</span>
                  </div>
                </article>
              );
            })
          )}
        </div>

        <p className="cw-fineprint" data-testid="order-history-signalr-notice">
          Durumlar mutfak hazırladıkça güncellenir. Son durumu görmek için Yenile&apos;ye dokunun.
        </p>
      </div>
    </BottomSheet>
  );
};
