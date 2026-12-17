import React, { useEffect, useState } from 'react';
import { Badge, Button, Drawer, EmptyState } from '@restaurant-order/ui';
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
    <Drawer isOpen={isOpen} onClose={onClose} title="Son Tamamlanan Fişler">
      {hasError && <p role="alert">Tamamlanan fişler alınamadı.</p>}
      {tickets?.length === 0 && (
        <EmptyState title="Tamamlanan Fiş Yok" description="Hazır işaretlenen fişler burada listelenir." />
      )}
      <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: '10px' }}>
        {tickets?.map((ticket) => {
          // Servis edilmiş ürün masadadır; yalnızca hâlâ hazır bekleyen kalem geri çağrılabilir.
          const canRecall = ticket.status === 'Ready';
          return (
            <li
              key={ticket.id}
              data-testid={`kds-completed-${ticket.id}`}
              style={{ padding: '12px', border: '1px solid var(--ro-color-border-strong)', borderRadius: '8px', display: 'flex', flexDirection: 'column', gap: '6px' }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px' }}>
                <strong style={{ overflowWrap: 'anywhere' }}>Masa {ticket.tableNumber} • Tur #{ticket.roundNumber}</strong>
                <Badge variant={canRecall ? 'success' : 'neutral'}>{canRecall ? 'Servis bekliyor' : 'Servis edildi'}</Badge>
              </div>
              <div style={{ fontSize: '0.85rem', color: 'var(--ro-color-text-muted)' }}>
                Geliş {formatTime(ticket.createdAtUtc)} • Hazır {formatTime(ticket.readyAtUtc)}
                {ticket.recallCount > 0 && ` • ${ticket.recallCount} kez geri çağrıldı (son ${formatTime(ticket.lastRecalledAtUtc)})`}
              </div>
              <div>{ticket.items.filter((i) => i.status !== 'Cancelled').map((i) => `${i.quantity}x ${i.itemName}`).join(', ')}</div>
              {canUpdate && canRecall && (
                <Button
                  variant="outline"
                  loading={busyTicketId === ticket.id}
                  onClick={() => void onAction(ticket, 'recall')}
                  style={{ minHeight: '48px' }}
                >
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
