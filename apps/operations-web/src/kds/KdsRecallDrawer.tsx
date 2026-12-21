import React, { useEffect, useState } from 'react';
import { Badge, Button, Drawer, EmptyState, Icon } from '@restaurant-order/ui';
import { KdsQueue, KdsTicketDto } from '@restaurant-order/contracts';
import { fetchKdsBoard, KdsTicketAction } from './api';

export interface KdsRecallDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  branchId: string;
  queue: KdsQueue;
  revision: number;
  canUpdate: boolean;
  busyTicketId: string | null;
  onAction: (ticket: KdsTicketDto, action: KdsTicketAction) => Promise<void>;
}

const formatTime = (value?: string | null) =>
  value ? new Date(value).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' }) : '-';

/** KDS-03: son tamamlanan 20 fiş ve yanlışlıkla tamamlanan fişi geri açma. */
export const KdsRecallDrawer: React.FC<KdsRecallDrawerProps> = ({
  isOpen, onClose, branchId, queue, revision, canUpdate, busyTicketId, onAction,
}) => {
  const [tickets, setTickets] = useState<KdsTicketDto[] | null>(null);
  const [hasError, setHasError] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    const controller = new AbortController();
    fetchKdsBoard(branchId, queue, 'Completed', controller.signal)
      .then((board) => {
        setTickets(board.tickets);
        setHasError(false);
      })
      .catch(() => {
        if (!controller.signal.aborted) setHasError(true);
      });
    return () => controller.abort();
  }, [isOpen, branchId, queue, revision]);

  return (
    <Drawer isOpen={isOpen} onClose={onClose} title="Son Tamamlanan Fişler" className="ops-drawer">
      {hasError && (
        <div role="alert" className="ops-note ops-note--danger">
          <Icon name="alert" size={18} />
          <p className="ops-note__text">Tamamlanan fişler alınamadı.</p>
        </div>
      )}
      {tickets?.length === 0 && (
        <EmptyState title="Tamamlanan Fiş Yok" description="Hazır işaretlenen son fişler burada listelenir; yanlışlıkla kapatılanı geri açabilirsiniz." />
      )}
      <ul className="kds-list">
        {tickets?.map((ticket) => {
          // Servis edilmiş ürün masadadır; yalnızca hâlâ hazır bekleyen kalem geri çağrılabilir.
          const canRecall = ticket.status === 'Ready';
          return (
            <li key={ticket.id} data-testid={`kds-completed-${ticket.id}`}>
              <div className="kds-list__head">
                <span className="kds-list__table">
                  <span className="ro-figure">{ticket.tableNumber}</span>
                  <span className="ops-muted">Tur #{ticket.roundNumber}</span>
                </span>
                <Badge variant={canRecall ? 'warning' : 'neutral'}>{canRecall ? 'Servis bekliyor' : 'Servis edildi'}</Badge>
              </div>
              <div className="kds-list__times">
                <span>Geliş {formatTime(ticket.createdAtUtc)}</span>
                <span>Hazır {formatTime(ticket.readyAtUtc)}</span>
                {ticket.recallCount > 0 && <span>{`${ticket.recallCount} kez geri çağrıldı (son ${formatTime(ticket.lastRecalledAtUtc)})`}</span>}
              </div>
              <ul className="ops-rows" style={{ listStyle: 'none', padding: 0 }}>
                {ticket.items.filter((i) => i.status !== 'Cancelled').map((i) => (
                  <li key={i.id}>
                    <span className="ops-qty">{i.quantity}x</span> {i.itemName}
                  </li>
                ))}
              </ul>
              {canUpdate && canRecall && (
                <Button
                  variant="outline"
                  loading={busyTicketId === ticket.id}
                  onClick={() => void onAction(ticket, 'recall')}
                  style={{ minHeight: '48px' }}
                >
                  <Icon name="refresh" size={18} />
                  Fişi Geri Çağır
                </Button>
              )}
            </li>
          );
        })}
      </ul>
    </Drawer>
  );
};
