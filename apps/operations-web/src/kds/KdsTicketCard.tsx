import React from 'react';
import { Badge, Button, Icon, type IconName } from '@restaurant-order/ui';
import { KdsTicketDto, KdsTicketItemDto } from '@restaurant-order/contracts';
import { KdsTicketAction } from './api';
import { getKdsTimer } from './kdsTimer';

export interface KdsTicketCardProps {
  ticket: KdsTicketDto;
  now: number;
  canUpdate: boolean;
  isBusy: boolean;
  onAction: (ticket: KdsTicketDto, action: KdsTicketAction, itemId?: string) => void;
}

const ITEM_STATUS: Record<string, { label: string; tone?: 'done' | 'cancelled'; icon?: IconName }> = {
  Submitted: { label: 'Sırada' },
  InPreparation: { label: 'Hazırlanıyor', icon: 'flame' },
  Ready: { label: 'Hazır', tone: 'done', icon: 'check' },
  Served: { label: 'Servis edildi', tone: 'done', icon: 'check' },
  Cancelled: { label: 'İptal', tone: 'cancelled', icon: 'ban' },
};

const KdsTicketLine: React.FC<{
  item: KdsTicketItemDto;
  disabled: boolean;
  canUpdate: boolean;
  onAction: (action: KdsTicketAction) => void;
}> = ({ item, disabled, canUpdate, onAction }) => {
  const status = ITEM_STATUS[item.status] ?? { label: item.status };
  const action: { type: KdsTicketAction; label: string } | null =
    item.status === 'InPreparation' ? { type: 'ready', label: 'Hazır' }
      : item.status === 'Ready' ? { type: 'recall', label: 'Geri Al' }
        : null;

  return (
    <li data-testid={`kds-item-${item.id}`} data-status={item.status} className="kds-item">
      <span className="kds-item__qty ro-figure">{item.quantity}x</span>{' '}
      <div className="kds-item__body">
        <div className="kds-item__name">
          {item.itemName}
          {item.variantName ? ` (${item.variantName})` : ''}
        </div>
        {item.modifiers.map((m) => (
          <div key={`${m.groupName}-${m.optionName}`} className="kds-item__mod">
            + {m.groupName}: {m.optionName}
          </div>
        ))}
        {item.customerNote && (
          <div className="kds-item__note">
            <Icon name="alert" size={18} strokeWidth={2.2} />
            <span>Not: {item.customerNote}</span>
          </div>
        )}
        <div className="kds-item__state" data-tone={status.tone}>
          {status.icon && <Icon name={status.icon} size={14} strokeWidth={2.2} />}
          {status.label}
        </div>
      </div>
      {canUpdate && action ? (
        <Button
          variant={action.type === 'ready' ? 'primary' : 'outline'}
          onClick={() => onAction(action.type)}
          disabled={disabled}
          aria-label={`${item.itemName} ${action.label}`}
          className="kds-item__action"
        >
          {action.type === 'ready' && <Icon name="check" size={18} />}
          {action.label}
        </Button>
      ) : (
        <span />
      )}
    </li>
  );
};

/** KDS-01 / KDS-02: tek istasyon fişi. Kâğıt fiş gibi: dev masa numarası, adetler dar kesim, notlar sarı kutuda. */
export const KdsTicketCard: React.FC<KdsTicketCardProps> = ({ ticket, now, canUpdate, isBusy, onAction }) => {
  const timer = getKdsTimer(ticket.createdAtUtc, now);
  const isQueued = ticket.status === 'Queued';

  return (
    <article
      aria-label={`Masa ${ticket.tableNumber}, Tur ${ticket.roundNumber}`}
      data-testid={`kds-ticket-${ticket.id}`}
      data-timer-level={timer.level}
      className="kds-ticket"
    >
      <header className="kds-ticket__head">
        <h2 className="kds-ticket__table">
          <span className="kds-ticket__table-label">Masa</span>
          <span className="kds-ticket__table-number ro-figure">{ticket.tableNumber}</span>
        </h2>
        <div className="kds-timer" role="timer" aria-label={`${timer.minutes} dakika, ${timer.label}`}>
          <span className="kds-timer__value ro-figure">
            {timer.minutes}
            <small> dk</small>
          </span>
          <span className="kds-timer__label">{timer.label}</span>
        </div>
      </header>

      <dl className="kds-ticket__meta">
        <div>
          <dt>Tur</dt>
          <dd>#{ticket.roundNumber}</dd>
        </div>
        <div>
          <dt>İstasyon</dt>
          <dd>{ticket.stationName ?? 'Atanmamış'}</dd>
        </div>
        <div>
          <dt>Kaynak</dt>
          <dd>{ticket.orderSource === 'Customer' ? 'QR' : 'Personel'}</dd>
        </div>
        {ticket.waiterName && (
          <div>
            <dt>Garson</dt>
            <dd>{ticket.waiterName}</dd>
          </div>
        )}
      </dl>

      <div className="kds-ticket__flags">
        <Badge variant={isQueued ? 'neutral' : 'primary'}>{isQueued ? 'Sırada' : 'Hazırlanıyor'}</Badge>
        {ticket.recallCount > 0 && <Badge variant="danger">{`Geri çağrıldı ×${ticket.recallCount}`}</Badge>}
      </div>

      <ul className="kds-items">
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
        <div className="kds-ticket__foot">
          <Button
            variant={isQueued ? 'secondary' : 'primary'}
            size="lg"
            loading={isBusy}
            onClick={() => onAction(ticket, isQueued ? 'acknowledge' : 'ready')}
          >
            {isQueued ? 'Hazırlığa Al' : 'Fişi Tamamla'}
          </Button>
        </div>
      )}
    </article>
  );
};
