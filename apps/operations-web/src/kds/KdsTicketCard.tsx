import React from 'react';
import { Badge, Button } from '@restaurant-order/ui';
import { KdsTicketDto, KdsTicketItemDto } from '@restaurant-order/contracts';
import { KdsTicketAction } from './api';
import { getKdsTimer, KDS_TIMER_COLORS } from './kdsTimer';

export interface KdsTicketCardProps {
  ticket: KdsTicketDto;
  now: number;
  canUpdate: boolean;
  isBusy: boolean;
  onAction: (ticket: KdsTicketDto, action: KdsTicketAction, itemId?: string) => void;
}

const ITEM_STATUS_LABELS: Record<string, string> = {
  Submitted: 'Sırada',
  InPreparation: 'Hazırlanıyor',
  Ready: '✓ Hazır',
  Served: '✓ Servis edildi',
  Cancelled: '✕ İptal',
};

const KdsTicketLine: React.FC<{
  item: KdsTicketItemDto;
  disabled: boolean;
  canUpdate: boolean;
  onAction: (action: KdsTicketAction) => void;
}> = ({ item, disabled, canUpdate, onAction }) => {
  const isCancelled = item.status === 'Cancelled';
  const action: { type: KdsTicketAction; label: string } | null =
    item.status === 'InPreparation' ? { type: 'ready', label: 'Hazır' }
      : item.status === 'Ready' ? { type: 'recall', label: 'Geri Al' }
        : null;

  return (
    <li
      data-testid={`kds-item-${item.id}`}
      style={{ display: 'flex', justifyContent: 'space-between', gap: '8px', padding: '8px 0', borderTop: '1px solid var(--ro-color-border)' }}
    >
      <div style={{ minWidth: 0, overflowWrap: 'anywhere' }}>
        <div style={{ fontSize: '1.1rem', fontWeight: 700, textDecoration: isCancelled ? 'line-through' : 'none' }}>
          {item.quantity}x {item.itemName}
          {item.variantName ? ` (${item.variantName})` : ''}
        </div>
        {item.modifiers.map((m) => (
          <div key={`${m.groupName}-${m.optionName}`} style={{ fontSize: '0.95rem', fontWeight: 600, color: 'var(--ro-color-info-text)' }}>
            + {m.groupName}: {m.optionName}
          </div>
        ))}
        {item.customerNote && (
          <div
            style={{ marginTop: '4px', padding: '4px 8px', fontWeight: 700, color: '#7c2d12', backgroundColor: '#ffedd5', border: '2px solid #ea580c', borderRadius: '6px' }}
          >
            ⚠ Not: {item.customerNote}
          </div>
        )}
        <div style={{ fontSize: '0.85rem', color: isCancelled ? 'var(--ro-color-error-text)' : 'var(--ro-color-text-muted)' }}>
          {ITEM_STATUS_LABELS[item.status] ?? item.status}
        </div>
      </div>
      {canUpdate && action && (
        <Button
          variant="outline"
          onClick={() => onAction(action.type)}
          disabled={disabled}
          aria-label={`${item.itemName} ${action.label}`}
          style={{ minHeight: '48px', flexShrink: 0 }}
        >
          {action.label}
        </Button>
      )}
    </li>
  );
};

/** KDS-01 / KDS-02: tek istasyon fişi. */
export const KdsTicketCard: React.FC<KdsTicketCardProps> = ({ ticket, now, canUpdate, isBusy, onAction }) => {
  const timer = getKdsTimer(ticket.createdAtUtc, now);
  const colors = KDS_TIMER_COLORS[timer.level];
  const isQueued = ticket.status === 'Queued';

  return (
    <article
      aria-label={`Masa ${ticket.tableNumber}, Tur ${ticket.roundNumber}`}
      data-testid={`kds-ticket-${ticket.id}`}
      data-timer-level={timer.level}
      style={{ display: 'flex', flexDirection: 'column', gap: '8px', padding: '14px', overflow: 'hidden', backgroundColor: 'var(--ro-color-surface)', border: `3px solid ${colors.border}`, borderRadius: '14px', boxShadow: 'var(--ro-shadow-md)' }}
    >
      <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px', margin: '-14px -14px 0', padding: '12px 14px', backgroundColor: colors.background, color: colors.text }}>
        <div style={{ minWidth: 0 }}>
          <h2 style={{ margin: 0, fontSize: '1.5rem', overflowWrap: 'anywhere' }}>Masa {ticket.tableNumber}</h2>
          <div style={{ fontSize: '0.85rem' }}>
            Tur #{ticket.roundNumber} • {ticket.stationName ?? 'İstasyon atanmamış'} • {ticket.orderSource === 'Customer' ? 'QR' : 'Personel'}{ticket.waiterName ? ` • Garson: ${ticket.waiterName}` : ''}
          </div>
        </div>
        <span
          style={{ padding: '4px 10px', borderRadius: '999px', fontWeight: 700, whiteSpace: 'nowrap', color: '#ffffff', backgroundColor: colors.text }}
        >
          {timer.minutes} dk • {timer.label}
        </span>
      </header>

      <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
        <Badge variant={isQueued ? 'warning' : 'primary'}>{isQueued ? 'Sırada' : 'Hazırlanıyor'}</Badge>
        {ticket.recallCount > 0 && <Badge variant="danger">{`Geri çağrıldı ×${ticket.recallCount}`}</Badge>}
      </div>

      <ul style={{ listStyle: 'none', margin: 0, padding: 0, flex: 1 }}>
        {ticket.items.map((item) => (
          <KdsTicketLine
            key={item.id}
            item={item}
            canUpdate={canUpdate}
            disabled={isBusy}
            onAction={(action) => onAction(ticket, action, item.id)}
          />
        ))}
      </ul>

      {canUpdate && (
        <Button
          variant={isQueued ? 'secondary' : 'primary'}
          size="lg"
          loading={isBusy}
          onClick={() => onAction(ticket, isQueued ? 'acknowledge' : 'ready')}
          style={{ minHeight: '56px', width: '100%', fontSize: '1.05rem' }}
        >
          {isQueued ? 'Hazırlığa Al' : 'Fişi Tamamla'}
        </Button>
      )}
    </article>
  );
};
