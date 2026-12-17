import { useCallback, useEffect, useRef, useState } from 'react';
import { useRealtimeEvents } from '@restaurant-order/ui';
import { refreshStaffSession, KdsQueue, KdsTicketDto } from '@restaurant-order/contracts';
import { ApiError } from '../floor/api';
import { fetchKdsBoard, KdsTicketAction, sendTicketAction } from './api';

/** Kaçan bir canlı olayın fişi ekranda saklamasına karşı emniyet yenilemesi. */
const SAFETY_REFRESH_MS = 30_000;
const CLOCK_TICK_MS = 15_000;
const COALESCE_MS = 80;

export interface UseKdsBoardOptions {
  tenantId?: string;
  branchId: string;
  queue: KdsQueue;
  onNewTickets: () => void;
  onSessionRevoked: () => void;
}

export function useKdsBoard({ tenantId, branchId, queue, onNewTickets, onSessionRevoked }: UseKdsBoardOptions) {
  const [tickets, setTickets] = useState<KdsTicketDto[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [isStale, setIsStale] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busyTicketId, setBusyTicketId] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  /** Katalog veya fiş değişince artar; açık yan paneller buna bakarak yenilenir. */
  const [revision, setRevision] = useState(0);

  const generationRef = useRef(0);
  const clockOffsetRef = useRef(0);
  const knownTicketIdsRef = useRef<Set<string> | null>(null);
  const refreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onNewTicketsRef = useRef(onNewTickets);
  onNewTicketsRef.current = onNewTickets;

  // Yalnızca en son başlatılan isteğin yanıtı uygulanır; geç gelen eski yanıt yeni listeyi ezemez.
  const load = useCallback(async () => {
    const generation = ++generationRef.current;
    try {
      const board = await fetchKdsBoard(branchId, queue, 'Active');
      if (generation !== generationRef.current) return;

      clockOffsetRef.current = new Date(board.serverTimeUtc).getTime() - Date.now();
      setNow(Date.now() + clockOffsetRef.current);

      const known = knownTicketIdsRef.current;
      if (known && board.tickets.some((t) => !known.has(t.id))) onNewTicketsRef.current();
      knownTicketIdsRef.current = new Set([...(known ?? []), ...board.tickets.map((t) => t.id)]);

      setTickets(board.tickets);
      setTotalCount(board.totalCount);
      setIsStale(false);
    } catch {
      // Ağ hatasında fişler ekrandan silinmez; mutfak eldeki listeyle çalışmayı sürdürür.
      if (generation === generationRef.current) setIsStale(true);
    } finally {
      if (generation === generationRef.current) setIsLoading(false);
    }
  }, [branchId, queue]);

  const scheduleRefresh = useCallback(() => {
    if (refreshTimerRef.current) clearTimeout(refreshTimerRef.current);
    refreshTimerRef.current = setTimeout(() => {
      setRevision((r) => r + 1);
      void load();
    }, COALESCE_MS);
  }, [load]);

  useEffect(() => {
    knownTicketIdsRef.current = null;
    setTickets([]);
    setTotalCount(0);
    setError(null);
    setIsStale(false);
    setIsLoading(true);
    void load();

    const refresh = setInterval(() => void load(), SAFETY_REFRESH_MS);
    const clock = setInterval(() => setNow(Date.now() + clockOffsetRef.current), CLOCK_TICK_MS);
    return () => {
      generationRef.current++;
      clearInterval(refresh);
      clearInterval(clock);
      if (refreshTimerRef.current) clearTimeout(refreshTimerRef.current);
    };
  }, [load]);

  const { status: realtimeStatus } = useRealtimeEvents({
    enabled: true,
    tenantId,
    branchId,
    refreshSession: refreshStaffSession,
    onEvent: scheduleRefresh,
    onResyncRequired: load,
    onSessionClosed: () => {
      setTickets([]);
      onSessionRevoked();
    },
  });

  const act = useCallback(
    async (ticket: KdsTicketDto, action: KdsTicketAction, itemId?: string) => {
      setBusyTicketId(ticket.id);
      setError(null);
      try {
        const updated = await sendTicketAction(branchId, ticket, action, itemId);
        const isActive = updated.status === 'Queued' || updated.status === 'Acknowledged';
        setTickets((prev) =>
          isActive ? prev.map((t) => (t.id === updated.id ? updated : t)) : prev.filter((t) => t.id !== updated.id)
        );
        // Geri çağrılan fiş kullanıcının kendi işlemidir; yeni sipariş sesi çalınmaz.
        knownTicketIdsRef.current?.add(updated.id);
      } catch (err) {
        setError(
          err instanceof ApiError && err.status === 409
            ? 'Fiş bu sırada değişti (iptal veya başka ekran). Liste yenilendi, lütfen kontrol edin.'
            : err instanceof ApiError
              ? err.message
              : 'Bağlantı kurulamadı; fiş değiştirilmedi. Lütfen tekrar deneyin.'
        );
      } finally {
        setBusyTicketId(null);
        scheduleRefresh();
      }
    },
    [branchId, scheduleRefresh]
  );

  return {
    tickets, totalCount, isLoading, isStale, error, busyTicketId, now, revision, realtimeStatus,
    act, reload: load, clearError: () => setError(null),
  };
}
