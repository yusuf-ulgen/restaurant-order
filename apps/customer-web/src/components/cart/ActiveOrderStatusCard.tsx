import React from 'react';
import type { CustomerOrderResponseDto } from '@restaurant-order/contracts';
import { orderStatusView } from '../../utils/orderStatus';
import { StatusLabel } from '../common/StatusLabel';

export interface ActiveOrderStatusCardProps {
  orders: CustomerOrderResponseDto[];
}

/** Masa ekranında son siparişin ve kalemlerinin mutfaktaki durumu. */
export const ActiveOrderStatusCard: React.FC<ActiveOrderStatusCardProps> = ({ orders }) => {
  if (!orders || orders.length === 0) return null;

  const latestOrder = orders[0];
  if (!latestOrder) return null;

  const orderStatus = orderStatusView(latestOrder.status);

  return (
    <section className="cw-latest" data-testid="active-order-status-card" aria-label="Son sipariş durumu">
      <div className="cw-latest__head">
        <h3>Son siparişiniz</h3>
        <StatusLabel tone={orderStatus.tone} data-testid="active-order-badge">
          {orderStatus.label}
        </StatusLabel>
      </div>
      {latestOrder.items.map((item) => {
        const itemStatus = orderStatusView(item.status);
        return (
          <div key={item.id} className="cw-latest__item" data-testid={`active-order-item-${item.id}`}>
            <span>
              {item.quantity}x {item.itemName}
            </span>
            <StatusLabel tone={itemStatus.tone} className="cw-status--plain" data-testid={`active-item-status-${item.id}`}>
              {itemStatus.label}
            </StatusLabel>
          </div>
        );
      })}
    </section>
  );
};
