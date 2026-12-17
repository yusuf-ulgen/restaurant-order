import React, { useState } from 'react';
import { AppShell, Button, EmptyState, RealtimeStatusBadge, Spinner, useAudioChime } from '@restaurant-order/ui';
import { KdsQueue } from '@restaurant-order/contracts';
import { useTerminal } from '../auth/TerminalContext';
import { KdsRecallDrawer } from './KdsRecallDrawer';
import { KdsStockDrawer } from './KdsStockDrawer';
import { KdsTicketCard } from './KdsTicketCard';
import { useKdsBoard } from './useKdsBoard';

const QUEUE_LABELS: Record<KdsQueue, string> = { Kitchen: 'Mutfak', Bar: 'Bar' };

export interface KdsViewProps {
  /** Verilirse (yönetici rolleri) salon ekranına dönüş sunulur. */
  onExit?: () => void;
}

/** KDS-01: istasyon fişi kuyruğu. Mutfak ve bar yalnızca kendi kuyruğunu görür; yöneticiler geçiş yapabilir. */
export const KdsView: React.FC<KdsViewProps> = ({ onExit }) => {
  const { terminal, staffUser, lockTerminal, logoutStaff } = useTerminal();
  const role = staffUser?.role;
  const canSwitchQueue = role !== 'Kitchen' && role !== 'Bar';
  // Sunucudaki kds.ticket.update matrisiyle aynı: işletme yöneticisi yalnızca görüntüler.
  const canUpdate = role !== 'RestaurantAdmin';

  const [queue, setQueue] = useState<KdsQueue>(role === 'Bar' ? 'Bar' : 'Kitchen');
  const [openPanel, setOpenPanel] = useState<'recall' | 'stock' | null>(null);
  const { isMuted, toggleMute, playChime } = useAudioChime();
  const branchId = terminal?.branchId ?? '';

  const board = useKdsBoard({
    tenantId: terminal?.tenantId,
    branchId,
    queue,
    onNewTickets: playChime,
    onSessionRevoked: lockTerminal,
  });

  const panelProps = { branchId, queue, revision: board.revision, canUpdate, onClose: () => setOpenPanel(null) };

  return (
    <AppShell
      variant="operations"
      maxWidth="full"
      header={{
        title: <h1 className="title">{QUEUE_LABELS[queue]} Ekranı</h1>,
        subtitle: <p className="subtitle">{`${terminal?.terminalName ?? ''} • ${board.totalCount} açık fiş`}</p>,
        actions: (
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <RealtimeStatusBadge status={board.realtimeStatus} />
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                lockTerminal();
                void logoutStaff();
              }}
            >
              Kilitle
            </Button>
          </div>
        ),
      }}
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
        {/* Araç çubuğu başlıkta değil: dar ekranda düğmeler kuyruk adını görünmez olana dek sıkıştırıyordu. */}
        <div role="toolbar" aria-label="KDS araçları" style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
          {canSwitchQueue && (Object.keys(QUEUE_LABELS) as KdsQueue[]).map((q) => (
            <Button key={q} variant={q === queue ? 'primary' : 'outline'} aria-pressed={q === queue} onClick={() => setQueue(q)}>
              {QUEUE_LABELS[q]}
            </Button>
          ))}
          <Button variant="outline" onClick={() => setOpenPanel('recall')}>Geri Çağır</Button>
          <Button variant="outline" onClick={() => setOpenPanel('stock')}>Stok (86)</Button>
          <Button variant="outline" onClick={toggleMute} aria-label={isMuted ? 'Sesi Aç' : 'Sesi Kapat'}>
            {isMuted ? '🔇' : '🔔'}
          </Button>
          {onExit && <Button variant="outline" onClick={onExit}>Salona Dön</Button>}
        </div>

        {board.isStale && (
          <div role="status" style={{ padding: '10px 14px', backgroundColor: 'var(--ro-color-warning-subtle)', border: '2px solid var(--ro-color-warning)', borderRadius: '8px', color: 'var(--ro-color-warning-text)' }}>
            ⚠️ Sunucuya ulaşılamıyor. Fişler güncel olmayabilir.{' '}
            <Button variant="outline" size="sm" onClick={() => void board.reload()}>Yenile</Button>
          </div>
        )}
        {board.error && (
          <div role="alert" style={{ padding: '10px 14px', backgroundColor: 'var(--ro-color-error-subtle)', border: '1px solid var(--ro-color-error-border)', borderRadius: '8px', color: 'var(--ro-color-error-text)' }}>
            {board.error}{' '}
            <Button variant="outline" size="sm" onClick={board.clearError}>Kapat</Button>
          </div>
        )}
        {board.totalCount > board.tickets.length && (
          <div role="status">{`En eski ${board.tickets.length} fiş gösteriliyor; toplam ${board.totalCount} açık fiş var.`}</div>
        )}

        {board.isLoading ? (
          <div style={{ display: 'flex', justifyContent: 'center', padding: '48px' }}>
            <Spinner size="lg" label="Fişler yükleniyor..." />
          </div>
        ) : board.tickets.length === 0 && !board.isStale ? (
          <EmptyState title="Bekleyen Fiş Yok" description={`${QUEUE_LABELS[queue]} kuyruğunda hazırlanacak sipariş bulunmuyor.`} />
        ) : (
          <div
            data-testid="kds-board"
            style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 300px), 1fr))', gap: '14px', alignItems: 'start' }}
          >
            {board.tickets.map((ticket) => (
              <KdsTicketCard
                key={ticket.id}
                ticket={ticket}
                now={board.now}
                canUpdate={canUpdate}
                isBusy={board.busyTicketId === ticket.id}
                onAction={(t, action, itemId) => void board.act(t, action, itemId)}
              />
            ))}
          </div>
        )}
      </div>

      <KdsRecallDrawer {...panelProps} isOpen={openPanel === 'recall'} busyTicketId={board.busyTicketId} onAction={board.act} />
      <KdsStockDrawer {...panelProps} isOpen={openPanel === 'stock'} />
    </AppShell>
  );
};
