import React, { useState } from 'react';
import { AppShell, Button, EmptyState, Icon, RealtimeStatusBadge, Spinner, useAudioChime } from '@restaurant-order/ui';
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
        className: 'kds-header',
        title: <h1 className="title">{QUEUE_LABELS[queue]} Ekranı</h1>,
        subtitle: <p className="subtitle">{`${terminal?.terminalName ? `${terminal.terminalName}, ` : ''}${board.totalCount} açık fiş`}</p>,
        actions: (
          <div className="ops-header-actions">
            <RealtimeStatusBadge status={board.realtimeStatus} />
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                lockTerminal();
                void logoutStaff();
              }}
            >
              <Icon name="lock" size={18} />
              <span className="ops-header-label">Kilitle</span>
            </Button>
          </div>
        ),
      }}
    >
      <div className="kds">
        {/* Araç çubuğu başlıkta değil: dar ekranda düğmeler kuyruk adını görünmez olana dek sıkıştırıyordu. */}
        <div role="toolbar" aria-label="KDS araçları" className="kds-toolbar">
          {canSwitchQueue && (
            <div className="ops-segmented" role="group" aria-label="Kuyruk">
              {(Object.keys(QUEUE_LABELS) as KdsQueue[]).map((q) => (
                <button key={q} type="button" aria-pressed={q === queue} onClick={() => setQueue(q)} style={{ minHeight: '42px' }}>
                  <Icon name={q === 'Bar' ? 'cup' : 'flame'} size={18} />
                  {QUEUE_LABELS[q]}
                </button>
              ))}
            </div>
          )}
          <span className="kds-toolbar__spacer" />
          <Button variant="outline" onClick={() => setOpenPanel('recall')}>
            <Icon name="refresh" size={18} />
            Geri Çağır
          </Button>
          <Button variant="outline" onClick={() => setOpenPanel('stock')}>
            <Icon name="ban" size={18} />
            Stok (86)
          </Button>
          <Button variant="outline" onClick={toggleMute} aria-label={isMuted ? 'Sesi Aç' : 'Sesi Kapat'} title={isMuted ? 'Sesi Aç' : 'Sesi Kapat'}>
            <Icon name={isMuted ? 'muted' : 'volume'} size={20} />
          </Button>
          {onExit && (
            <Button variant="outline" onClick={onExit}>
              <Icon name="arrowLeft" size={18} />
              Salona Dön
            </Button>
          )}
        </div>

        {board.isStale && (
          <div role="status" className="ops-note ops-note--warning">
            <Icon name="wifiOff" size={20} />
            <p className="ops-note__text">Sunucuya ulaşılamıyor. Fişler güncel olmayabilir.</p>
            <Button variant="outline" size="sm" onClick={() => void board.reload()}>Yenile</Button>
          </div>
        )}
        {board.error && (
          <div role="alert" className="ops-note ops-note--danger">
            <Icon name="alert" size={20} />
            <p className="ops-note__text">{board.error}</p>
            <Button variant="outline" size="sm" onClick={board.clearError}>Kapat</Button>
          </div>
        )}
        {board.totalCount > board.tickets.length && (
          <div role="status" className="ops-note ops-note--info">
            <Icon name="info" size={20} />
            <p className="ops-note__text">{`En eski ${board.tickets.length} fiş gösteriliyor; toplam ${board.totalCount} açık fiş var.`}</p>
          </div>
        )}

        {board.isLoading ? (
          <div className="ops-loading">
            <Spinner size="lg" label="Fişler yükleniyor..." />
          </div>
        ) : board.tickets.length === 0 && !board.isStale ? (
          <EmptyState
            title="Bekleyen Fiş Yok"
            description={`${QUEUE_LABELS[queue]} kuyruğu boş. Yeni sipariş geldiğinde fiş burada belirir ve sesli uyarı çalar.`}
          />
        ) : (
          <div data-testid="kds-board" className="kds-board">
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
