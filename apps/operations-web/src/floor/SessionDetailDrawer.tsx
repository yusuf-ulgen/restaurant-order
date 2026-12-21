import React, { useState, useEffect, useCallback } from 'react';
import {
  Drawer,
  Button,
  Icon,
  Spinner,
  Input,
  FormField,
} from '@restaurant-order/ui';
import {
  TableFloorStatusDto,
  DiningSessionDto,
  StaffOrderResponseDto,
  StaffOrderItemDto,
  StaffServiceRequestDto,
} from '@restaurant-order/contracts';
import { useTerminalOptional, TerminalContextValue } from '../auth/TerminalContext';
import {
  resolveTableOperationalStatus,
  TABLE_STATUS_VISUALS,
  calculateSeatedDurationMinutes,
} from './types';
import { SessionRounds } from '../printing/SessionRounds';
import { StaffOrderDrawer } from './StaffOrderDrawer';
import { CancelItemModal } from './CancelItemModal';
import { SessionBillPanel } from '../billing/SessionBillPanel';
import {
  fetchSessionDetail,
  fetchSessionOrders,
  fetchTableServiceRequests,
  openSession,
  activateSession,
  requestBill,
  acknowledgeServiceRequest,
  completeServiceRequest,
  ApiError,
} from './api';

export interface SessionDetailDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  branchId: string;
  tableFloorDto: TableFloorStatusDto | null;
  onRefreshFloor: () => Promise<void>;
  onOpenMovementModal: (sourceTable: TableFloorStatusDto) => void;
  terminalContext?: TerminalContextValue;
}

export const SessionDetailDrawer: React.FC<SessionDetailDrawerProps> = ({
  isOpen,
  onClose,
  branchId,
  tableFloorDto,
  onRefreshFloor,
  onOpenMovementModal,
  terminalContext: customTerminalContext,
}) => {
  const optionalContext = useTerminalOptional();
  const terminalContext: TerminalContextValue = customTerminalContext || optionalContext || {
    terminal: null,
    state: 'AUTHENTICATED',
    isEnrolled: true,
    staffUser: null,
    isLoading: false,
    error: null,
    activateTerminal: async () => false,
    loginWithPin: async () => false,
    logoutStaff: async () => {},
    lockTerminal: () => {},
    deactivateTerminal: async () => {},
  };
  const [session, setSession] = useState<DiningSessionDto | null>(null);
  const [orders, setOrders] = useState<StaffOrderResponseDto[]>([]);
  const [serviceRequests, setServiceRequests] = useState<StaffServiceRequestDto[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [guestCountInput, setGuestCountInput] = useState<number>(2);

  const [isOrderDrawerOpen, setIsOrderDrawerOpen] = useState<boolean>(false);
  const [cancellingItemData, setCancellingItemData] = useState<{
    order: StaffOrderResponseDto;
    item: StaffOrderItemDto;
  } | null>(null);

  const table = tableFloorDto?.table;
  const initialSession = tableFloorDto?.activeSession;

  // Oturum ve ilişkili verileri yükleme
  const loadDetailData = useCallback(async (sessionId: string) => {
    setIsLoading(true);
    setActionError(null);
    try {
      const [sessionData, ordersData, requestsData] = await Promise.all([
        fetchSessionDetail(branchId, sessionId),
        fetchSessionOrders(branchId, sessionId),
        fetchTableServiceRequests(branchId, table?.id, sessionId),
      ]);
      setSession(sessionData);
      setOrders(ordersData);
      setServiceRequests(requestsData);
    } catch (err: unknown) {
      if (err instanceof ApiError) {
        setActionError(err.message);
      } else {
        setActionError('Oturum bilgileri yüklenemedi.');
      }
    } finally {
      setIsLoading(false);
    }
  }, [branchId, table?.id]);

  useEffect(() => {
    if (!isOpen || !tableFloorDto) {
      setSession(null);
      setOrders([]);
      setServiceRequests([]);
      setActionError(null);
      return;
    }

    if (initialSession?.id) {
      loadDetailData(initialSession.id);
    } else {
      setSession(null);
      setOrders([]);
      // Masa oturumu yoksa bile masaya ait servis çağrılarını kontrol et
      if (table?.id) {
        fetchTableServiceRequests(branchId, table.id)
          .then(setServiceRequests)
          .catch(() => {});
      }
    }
  }, [isOpen, tableFloorDto, initialSession?.id, branchId, table?.id, loadDetailData]);

  if (!tableFloorDto || !table) return null;

  const currentStatus = resolveTableOperationalStatus(tableFloorDto);
  const visual = TABLE_STATUS_VISUALS[currentStatus];
  const activeSessionId = session?.id || initialSession?.id;
  const seatedDuration = calculateSeatedDurationMinutes(session?.createdAtUtc || initialSession?.createdAtUtc);
  const openRequests = serviceRequests.filter((r) => r.status !== 'Completed' && r.status !== 'Cancelled');

  // Aksiyonlar
  const handleOpenSession = async () => {
    setIsSubmitting(true);
    setActionError(null);
    try {
      await openSession(branchId, table.id, guestCountInput);
      await onRefreshFloor();
      onClose();
    } catch (err: unknown) {
      setActionError(err instanceof ApiError ? err.message : 'Oturum açılamadı.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleActivateSession = async () => {
    if (!activeSessionId) return;
    const token = session?.concurrencyToken || initialSession?.concurrencyToken;
    if (!token) return;

    setIsSubmitting(true);
    setActionError(null);
    try {
      await activateSession(branchId, activeSessionId, token);
      await onRefreshFloor();
      await loadDetailData(activeSessionId);
    } catch (err: unknown) {
      setActionError(err instanceof ApiError ? err.message : 'Oturum aktifleştirilemedi.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleRequestBill = async () => {
    if (!activeSessionId) return;
    const token = session?.concurrencyToken || initialSession?.concurrencyToken;
    if (!token) return;

    setIsSubmitting(true);
    setActionError(null);
    try {
      await requestBill(branchId, activeSessionId, token);
      await onRefreshFloor();
      await loadDetailData(activeSessionId);
    } catch (err: unknown) {
      setActionError(err instanceof ApiError ? err.message : 'Hesap isteme işlemi başarısız oldu.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleAcknowledgeRequest = async (sr: StaffServiceRequestDto) => {
    setIsSubmitting(true);
    setActionError(null);
    try {
      await acknowledgeServiceRequest(branchId, sr.id, sr.concurrencyToken);
      if (activeSessionId) await loadDetailData(activeSessionId);
      await onRefreshFloor();
    } catch (err: unknown) {
      setActionError(err instanceof ApiError ? err.message : 'Çağrı kabul edilemedi.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCompleteRequest = async (sr: StaffServiceRequestDto) => {
    setIsSubmitting(true);
    setActionError(null);
    try {
      await completeServiceRequest(branchId, sr.id, sr.concurrencyToken);
      if (activeSessionId) await loadDetailData(activeSessionId);
      await onRefreshFloor();
    } catch (err: unknown) {
      setActionError(err instanceof ApiError ? err.message : 'Çağrı tamamlanamadı.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Drawer
      isOpen={isOpen}
      onClose={onClose}
      title={`${table.tableNumber} - ${table.name}`}
      size="lg"
      className="ops-drawer"
    >
      <div className="ops-stack" style={{ paddingBottom: 'var(--ro-space-6)' }}>
        {/* Oturum özeti: durum, kapasite ve oturma süresi */}
        <div className="ops-session-summary" data-table-status={currentStatus}>
          <div>
            <span className="ops-session-summary__status">{visual.label}</span>
            <dl className="ops-facts">
              <div>
                <dt>Kapasite</dt>
                <dd className="ro-figure">{table.capacity}<small>kişi</small></dd>
              </div>
              {activeSessionId && (
                <div>
                  <dt>Oturma süresi</dt>
                  <dd className="ro-figure">{seatedDuration}<small>dk</small></dd>
                </div>
              )}
            </dl>
          </div>

          {activeSessionId && session?.status === 'Active' && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => onOpenMovementModal(tableFloorDto)}
              style={{ minHeight: '44px' }}
              title="Masayı başka masaya taşı veya birleştir"
            >
              <Icon name="move" size={18} />
              Taşı / Birleştir
            </Button>
          )}
        </div>

        {actionError && (
          <div role="alert" className="ops-note ops-note--danger">
            <Icon name="alert" size={18} />
            <p className="ops-note__text">{actionError}</p>
          </div>
        )}

        {!activeSessionId ? (
          <div className="ops-open-session">
            <p><strong>Masa boş.</strong> Misafirler oturduysa kişi sayısını girip oturumu açın.</p>
            <FormField id="guest-count-input" label="Kişi Sayısı:">
              <Input
                type="number"
                min={1}
                max={table.capacity * 2}
                value={guestCountInput}
                onChange={(e) => setGuestCountInput(Math.max(1, parseInt(e.target.value, 10) || 1))}
                className="ro-figure"
              />
            </FormField>
            <Button
              variant="primary"
              size="lg"
              onClick={handleOpenSession}
              disabled={isSubmitting || !table.isActive}
              style={{ width: '100%' }}
            >
              {isSubmitting ? <Spinner size="sm" /> : 'Oturumu Aç'}
            </Button>
          </div>
        ) : isLoading ? (
          <div className="ops-loading" style={{ minHeight: '160px' }}>
            <Spinner size="md" />
            <p>Oturum ve siparişler yükleniyor…</p>
          </div>
        ) : (
          <>
            {openRequests.length > 0 && (
              <section className="ops-note ops-note--attention" style={{ flexDirection: 'column', alignItems: 'stretch' }} aria-label="Bekleyen Servis Çağrıları">
                <h3 className="ops-section__title" style={{ fontSize: 'var(--ro-font-size-md)' }}>
                  <Icon name="serviceBell" size={18} />
                  Bekleyen Servis Çağrıları
                </h3>
                <div>
                  {openRequests.map((sr) => (
                    <div key={sr.id} className="ops-call-row">
                      <div className="ops-call-row__text">
                        <strong>{sr.requestType}</strong>
                        {sr.note && <span className="ops-call-row__note">"{sr.note}"</span>}
                        <span className="ops-call-row__state">Durum: {sr.status}</span>
                      </div>
                      <div className="ops-actions">
                        {sr.status === 'Open' && (
                          <Button variant="outline" size="sm" onClick={() => handleAcknowledgeRequest(sr)} disabled={isSubmitting}>Kabul Et</Button>
                        )}
                        <Button variant="primary" size="sm" onClick={() => handleCompleteRequest(sr)} disabled={isSubmitting}>Tamamla</Button>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}

            <SessionRounds
              branchId={branchId}
              sessionId={activeSessionId}
              orders={orders}
              onChanged={() => loadDetailData(activeSessionId)}
              onCancelItem={(ord, it) => setCancellingItemData({ order: ord, item: it })}
            />

            <div className="ops-stack ops-stack--tight">
              {session?.status === 'Active' && (
                <Button
                  variant="primary"
                  size="lg"
                  onClick={() => setIsOrderDrawerOpen(true)}
                  disabled={isSubmitting}
                  style={{ width: '100%' }}
                >
                  <Icon name="plus" size={20} />
                  Yeni Sipariş Gir
                </Button>
              )}

              {session?.status === 'Open' && (
                <Button
                  variant="primary"
                  size="lg"
                  onClick={handleActivateSession}
                  disabled={isSubmitting}
                  style={{ width: '100%' }}
                >
                  {isSubmitting ? <Spinner size="sm" /> : 'Oturumu Başlat / Aktifleştir'}
                </Button>
              )}

              {session?.status === 'Active' && (
                <Button
                  variant="outline"
                  size="lg"
                  onClick={handleRequestBill}
                  disabled={isSubmitting}
                  style={{ width: '100%' }}
                >
                  {isSubmitting ? <Spinner size="sm" /> : <><Icon name="receipt" size={20} />Hesap İste</>}
                </Button>
              )}
            </div>
          </>
        )}

        {/* WAIT-06: yükleme dalının dışında durur; salon yenilenirken yarım kalan ödeme formu kaybolmaz. */}
        {activeSessionId && session?.status === 'BillRequested' && (
          <SessionBillPanel
            key={session.id}
            branchId={branchId}
            session={session}
            staffUser={terminalContext.staffUser}
            revision={tableFloorDto}
            onSessionChanged={() => loadDetailData(session.id)}
            onClosed={async () => {
              await onRefreshFloor();
              onClose();
            }}
          />
        )}
      </div>

      {isOrderDrawerOpen && session && table && (
        <StaffOrderDrawer
          isOpen={isOrderDrawerOpen}
          branchId={branchId}
          session={session}
          tableNumber={table.tableNumber}
          terminalContext={terminalContext}
          onClose={() => setIsOrderDrawerOpen(false)}
          onOrderCreated={async () => {
            await loadDetailData(session.id);
            await onRefreshFloor();
          }}
        />
      )}

      {cancellingItemData && session && (
        <CancelItemModal
          isOpen={Boolean(cancellingItemData)}
          branchId={branchId}
          sessionId={session.id}
          order={cancellingItemData.order}
          item={cancellingItemData.item}
          terminalContext={terminalContext}
          onClose={() => setCancellingItemData(null)}
          onItemCancelled={async () => {
            await loadDetailData(session.id);
            await onRefreshFloor();
          }}
        />
      )}
    </Drawer>
  );
};
