import React from 'react';
import { Badge, Icon } from '@restaurant-order/ui';
import { StaffOrderItemDto, StaffOrderResponseDto } from '@restaurant-order/contracts';
import { formatMoneyMinorUnits } from './types';

export interface SessionOrderRoundsListProps {
  orders: StaffOrderResponseDto[];
  onCancelItem?: (order: StaffOrderResponseDto, item: StaffOrderItemDto) => void;
  /** Çağıranın şu anda servis edildi işaretleyebileceği kalemler. */
  servableItemIds?: string[];
  isBusy?: boolean;
  onServeItem?: (order: StaffOrderResponseDto, item: StaffOrderItemDto) => void;
  onReprintOrder?: (order: StaffOrderResponseDto) => void;
}

export const SessionOrderRoundsList: React.FC<SessionOrderRoundsListProps> = ({
  orders,
  onCancelItem,
  servableItemIds = [],
  isBusy = false,
  onServeItem,
  onReprintOrder,
}) => {
  const totalSubtotal = orders.reduce((sum, ord) => sum + (ord.subtotalMinorUnits ?? 0), 0);
  const totalTax = orders.reduce((sum, ord) => sum + (ord.taxMinorUnits ?? 0), 0);
  const totalServiceCharge = orders.reduce((sum, ord) => sum + (ord.serviceChargeMinorUnits ?? 0), 0);
  const grandTotal = orders.reduce((sum, ord) => sum + (ord.totalMinorUnits ?? 0), 0);

  return (
    <div className="ops-stack">
      <section className="ops-section">
        <h3 className="ops-section__title">Siparişler ({orders.length} Tur)</h3>
        {orders.length === 0 ? (
          <p className="ops-empty-line">Henüz sipariş yok. Masanın ilk siparişini aşağıdan girin.</p>
        ) : (
          <div className="ops-rounds">
            {orders.map((ord) => (
              <article key={ord.id} className="ops-round">
                <div className="ops-round__head">
                  <span>Tur #{ord.roundNumber}</span>
                  <Badge variant={ord.status === 'Submitted' ? 'primary' : 'neutral'}>{ord.status}</Badge>
                </div>
                <ul className="ops-round__lines">
                  {ord.items.map((it) => {
                    const isCancelled = it.status === 'Cancelled';
                    return (
                      <li key={it.id} className="ops-round__line" data-cancelled={isCancelled}>
                        <div className="ops-round__item">
                          <span>
                            {it.quantity}x {it.itemName} {it.variantName ? `(${it.variantName})` : ''}
                          </span>
                          <span className="ops-round__state">Durum: {it.status}</span>
                        </div>
                        <div className="ops-round__side">
                          <span className="ops-round__price">
                            {formatMoneyMinorUnits(it.lineTotalMinorUnits, ord.currency)}
                          </span>
                          {onServeItem && servableItemIds.includes(it.id) && (
                            <button
                              type="button"
                              className="ops-line-btn ops-line-btn--serve"
                              disabled={isBusy}
                              onClick={() => onServeItem(ord, it)}
                              aria-label={`${it.itemName} Servis Edildi`}
                            >
                              <Icon name="check" size={14} />
                              Servis Edildi
                            </button>
                          )}
                          {!isCancelled && onCancelItem && (
                            <button
                              type="button"
                              className="ops-line-btn ops-line-btn--cancel"
                              onClick={() => onCancelItem(ord, it)}
                              aria-label={`${it.itemName} İptal Et`}
                            >
                              İptal
                            </button>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
                {onReprintOrder && ord.status !== 'Cancelled' && (
                  <div className="ops-round__foot">
                    <button type="button" className="ops-line-btn" disabled={isBusy} onClick={() => onReprintOrder(ord)}>
                      <Icon name="printer" size={14} />
                      Hazırlık Fişini Yeniden Yazdır
                    </button>
                  </div>
                )}
              </article>
            ))}
          </div>
        )}
      </section>

      {/* WAIT-06 sınırı: yalnızca sipariş toplamı önizlemesi; tahsilat hesap panelindedir. */}
      {orders.length > 0 && (
        <section className="ops-section" aria-label="Sipariş Toplamı">
          <div className="ops-rows">
            <div className="ops-row">
              <span>Ara toplam</span>
              <span>{formatMoneyMinorUnits(totalSubtotal)}</span>
            </div>
            <div className="ops-row">
              <span>KDV</span>
              <span>{formatMoneyMinorUnits(totalTax)}</span>
            </div>
            {totalServiceCharge > 0 && (
              <div className="ops-row">
                <span>Servis ücreti</span>
                <span>{formatMoneyMinorUnits(totalServiceCharge)}</span>
              </div>
            )}
            <div className="ops-row ops-row--total">
              <span>Sipariş toplamı</span>
              <span>{formatMoneyMinorUnits(grandTotal)}</span>
            </div>
          </div>
        </section>
      )}
    </div>
  );
};
