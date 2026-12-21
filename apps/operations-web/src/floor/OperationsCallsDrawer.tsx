import React, { useState } from 'react';
import {
  Modal,
  Button,
  Badge,
  EmptyState,
  Icon,
  IconButton,
  Spinner,
  type IconName,
} from '@restaurant-order/ui';
import {
  StaffServiceRequestDto,
  ReadyOrderItemDto,
} from '@restaurant-order/contracts';
import { OperationalNotification } from './useOperationsRealtimeCoordinator';

export interface OperationsCallsDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  activeRequests: StaffServiceRequestDto[];
  readyItems: ReadyOrderItemDto[];
  notifications: OperationalNotification[];
  onAcknowledgeRequest: (requestId: string, concurrencyToken: string) => Promise<void>;
  onCompleteRequest: (requestId: string, concurrencyToken: string) => Promise<void>;
  /** Verilmezse (yetkisiz rol) servis aksiyonu gösterilmez. */
  onServeItem?: (item: ReadyOrderItemDto) => Promise<void>;
  onDismissNotification: (id: string) => void;
  onClearAllNotifications: () => void;
  onGoToTable?: (tableId: string) => void;
  isOperating: boolean;
  actionError?: string | null;
  onClearActionError?: () => void;
  realtimeStatus?: string;
}

type TabType = 'calls' | 'ready' | 'stream';

function formatWaitingTime(createdAtUtc: string): string {
  try {
    const diffMs = Date.now() - new Date(createdAtUtc).getTime();
    const diffSec = Math.floor(diffMs / 1000);
    if (diffSec < 60) return `${Math.max(1, diffSec)} sn önce`;
    const diffMin = Math.floor(diffSec / 60);
    if (diffMin < 60) return `${diffMin} dk önce`;
    const diffHour = Math.floor(diffMin / 60);
    return `${diffHour} sa önce`;
  } catch {
    return 'Az önce';
  }
}

function getRequestTypeLabel(type: string): string {
  switch (type) {
    case 'Waiter': return 'Garson Çağrısı';
    case 'Water': return 'Su İsteği';
    case 'Napkin': return 'Peçete İsteği';
    case 'Assistance': return 'Yardım / Bilgi';
    default: return type;
  }
}

export const OperationsCallsDrawer: React.FC<OperationsCallsDrawerProps> = ({
  isOpen,
  onClose,
  activeRequests,
  readyItems,
  notifications,
  onAcknowledgeRequest,
  onCompleteRequest,
  onServeItem,
  onDismissNotification,
  onClearAllNotifications,
  onGoToTable,
  isOperating,
  actionError,
  onClearActionError,
  realtimeStatus,
}) => {
  const [activeTab, setActiveTab] = useState<TabType>('calls');
  const [operatingId, setOperatingId] = useState<string | null>(null);

  const handleAction = async (id: string, action: () => Promise<void>) => {
    setOperatingId(id);
    try {
      await action();
    } finally {
      setOperatingId(null);
    }
  };

  const handleTableNavigation = (tableId: string) => {
    onClose();
    if (onGoToTable) {
      onGoToTable(tableId);
    }
  };

  const tabs: { id: TabType; label: string; icon: IconName; count: number; attention: boolean }[] = [
    { id: 'calls', label: 'Çağrılar', icon: 'serviceBell', count: activeRequests.length, attention: activeRequests.length > 0 },
    { id: 'ready', label: 'Hazır Ürünler', icon: 'utensils', count: readyItems.length, attention: readyItems.length > 0 },
    { id: 'stream', label: 'Olay Akışı', icon: 'pulse', count: notifications.length, attention: false },
  ];

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Aktif Çağrılar"
      description="Masalardan gelen servis ve hesap çağrıları"
      size="md"
      className="ops-sheet-modal"
    >
      <div className="ops-stack" style={{ minHeight: '380px' }}>
        {realtimeStatus && realtimeStatus !== 'connected' && (
          <div role="alert" className="ops-note ops-note--warning">
            <Icon name="wifiOff" size={18} />
            <p className="ops-note__text">Canlı bağlantı durumu: {realtimeStatus}. Yeni çağrılar için liste otomatik yenilenecektir.</p>
          </div>
        )}

        {actionError && (
          <div role="alert" className="ops-note ops-note--danger">
            <Icon name="alert" size={18} />
            <p className="ops-note__text">{actionError}</p>
            {onClearActionError && (
              <IconButton aria-label="Uyarıyı kapat" size="sm" icon={<Icon name="close" size={16} />} onClick={onClearActionError} />
            )}
          </div>
        )}

        <div className="ops-tabs">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              className="ops-tab"
              aria-pressed={activeTab === tab.id}
              onClick={() => setActiveTab(tab.id)}
            >
              <Icon name={tab.icon} size={18} />
              <span>{tab.label}</span>
              <span className="ops-tab__count" data-attention={tab.attention}>{tab.count}</span>
            </button>
          ))}
        </div>

        {activeTab === 'calls' && (
          activeRequests.length === 0 && notifications.length === 0 ? (
            <EmptyState
              title="Bekleyen Çağrı Yok"
              description="Masalardan açık garson ya da hesap çağrısı yok. Yeni çağrı geldiğinde burada ve sesli uyarıyla görünür."
            />
          ) : activeRequests.length === 0 ? (
            <ul className="ops-feed">
              {notifications.map((notif) => (
                <li key={notif.id} className="ops-feed__item" style={{ gridTemplateColumns: '1fr' }}>
                  <div className="ops-feed__main">
                    <span className="ops-feed__title">{notif.title}</span>
                    <span className="ops-feed__time">{notif.time}</span>
                  </div>
                  <p className="ops-feed__detail">{notif.eventType}</p>
                </li>
              ))}
            </ul>
          ) : (
            <ul className="ops-feed">
              {activeRequests.map((req) => {
                const isItemBusy = operatingId === req.id || isOperating;
                const isAcknowledged = req.status === 'Acknowledged';

                return (
                  <li key={req.id} data-testid={`service-request-card-${req.id}`} className="ops-feed__item">
                    <span className="ops-feed__table ro-figure">Masa {req.tableNumber}</span>
                    <div className="ops-feed__main">
                      <span className="ops-feed__title">
                        <span>{getRequestTypeLabel(req.requestType)}</span>
                        <Badge variant={isAcknowledged ? 'neutral' : 'warning'}>
                          {isAcknowledged ? 'İşleme Alındı' : 'Bekliyor'}
                        </Badge>
                      </span>
                      <span className="ops-feed__time">{formatWaitingTime(req.createdAtUtc)}</span>
                    </div>
                    {req.note && <p className="ops-feed__detail" style={{ gridColumn: 2 }}>Not: "{req.note}"</p>}
                    <div className="ops-feed__actions">
                      <Button variant="ghost" size="sm" onClick={() => handleTableNavigation(req.tableId)} disabled={isItemBusy}>
                        Masaya Git
                      </Button>
                      {!isAcknowledged ? (
                        <Button
                          variant="primary"
                          size="sm"
                          onClick={() => handleAction(req.id, () => onAcknowledgeRequest(req.id, req.concurrencyToken))}
                          disabled={isItemBusy}
                        >
                          {isItemBusy ? <Spinner size="sm" /> : 'Kabul Et'}
                        </Button>
                      ) : (
                        <Button
                          variant="primary"
                          size="sm"
                          onClick={() => handleAction(req.id, () => onCompleteRequest(req.id, req.concurrencyToken))}
                          disabled={isItemBusy}
                        >
                          {isItemBusy ? <Spinner size="sm" /> : 'Tamamla'}
                        </Button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )
        )}

        {activeTab === 'ready' && (
          readyItems.length === 0 ? (
            <EmptyState
              title="Servis Bekleyen Hazır Ürün Yok"
              description="Mutfak ya da bar bir ürünü hazır işaretlediğinde burada görünür."
            />
          ) : (
            <ul className="ops-feed">
              {readyItems.map((item) => (
                <li key={`${item.orderId}-${item.itemId}`} data-testid={`ready-item-card-${item.itemId}`} className="ops-feed__item">
                  <span className="ops-feed__table ro-figure">Masa {item.tableNumber}</span>
                  <div className="ops-feed__main">
                    <span className="ops-feed__title">
                      {item.quantity}x {item.itemName} {item.variantName ? `(${item.variantName})` : ''}
                    </span>
                    <span className="ops-feed__time">Tur #{item.roundNumber}</span>
                  </div>
                  <div className="ops-feed__actions">
                    <Button variant="outline" size="sm" onClick={() => handleTableNavigation(item.tableId)}>
                      Masaya Git
                    </Button>
                    {onServeItem && (
                      <Button
                        variant="primary"
                        size="sm"
                        disabled={isOperating || operatingId === item.itemId}
                        onClick={() => void handleAction(item.itemId, () => onServeItem(item))}
                      >
                        <Icon name="check" size={16} />
                        Servis Edildi
                      </Button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )
        )}

        {activeTab === 'stream' && (
          <div className="ops-stack ops-stack--tight">
            <div className="ops-section__head">
              <span className="ops-muted">Bildirimi kapatmak çağrıyı sonlandırmaz.</span>
              {notifications.length > 0 && (
                <Button variant="ghost" size="sm" onClick={onClearAllNotifications}>
                  Tümünü Temizle
                </Button>
              )}
            </div>

            {notifications.length === 0 ? (
              <EmptyState
                title="Bildirim Bulunmuyor"
                description="Bu vardiyada yeni operasyon bildirimi gelmedi."
              />
            ) : (
              <ul className="ops-feed">
                {notifications.map((notif) => (
                  <li key={notif.id} className="ops-feed__item" style={{ gridTemplateColumns: '1fr auto' }}>
                    <div className="ops-feed__main" style={{ flexDirection: 'column', alignItems: 'flex-start' }}>
                      <span className="ops-feed__title">{notif.title}</span>
                      {notif.subtitle && <span className="ops-feed__detail">{notif.subtitle}</span>}
                      <span className="ops-feed__time">{notif.time}</span>
                    </div>
                    <IconButton
                      aria-label="Bildirimi Kapat"
                      title="Bildirimi Kapat"
                      icon={<Icon name="close" size={18} />}
                      onClick={() => onDismissNotification(notif.id)}
                    />
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
};
