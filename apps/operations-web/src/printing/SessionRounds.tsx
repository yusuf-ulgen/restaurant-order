import React, { useEffect, useState } from 'react';
import { StaffOrderItemDto, StaffOrderResponseDto } from '@restaurant-order/contracts';
import { ApiError, serveOrderItem } from '../floor/api';
import { SessionOrderRoundsList } from '../floor/SessionOrderRoundsList';
import { useIdempotentKey } from '../billing/useIdempotentKey';
import { fetchPrintingStatus, fetchServableItemIds, printRequestError, reprintOrder } from './api';

export interface SessionRoundsProps {
  branchId: string;
  sessionId: string;
  orders: StaffOrderResponseDto[];
  onCancelItem: (order: StaffOrderResponseDto, item: StaffOrderItemDto) => void;
  onChanged: () => Promise<void>;
}

/**
 * Sipariş turlarına iki masa işlemi ekler: servis edildi işaretleme ve hazırlık fişini yeniden basma.
 * Hangi kalemin servis edilebileceğine sunucu karar verir (hazır kalem veya hazırlık ekranı kapalı kuyruk).
 */
export const SessionRounds: React.FC<SessionRoundsProps> = ({ branchId, sessionId, orders, onCancelItem, onChanged }) => {
  const [servableIds, setServableIds] = useState<string[]>([]);
  const [canPrint, setCanPrint] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [message, setMessage] = useState<{ text: string; isError: boolean } | null>(null);
  const { keyFor, reset } = useIdempotentKey();

  useEffect(() => {
    const controller = new AbortController();
    // Bu bilgiler yalnızca ek düğmeleri gösterir; alınamazsa sipariş listesi olduğu gibi kullanılır.
    fetchServableItemIds(branchId, sessionId, controller.signal).then((ids) => setServableIds(Array.isArray(ids) ? ids : []), () => {});
    fetchPrintingStatus(branchId, controller.signal).then((s) => setCanPrint(s.isConfigured === true), () => {});
    return () => controller.abort();
  }, [branchId, sessionId, orders]);

  const run = async (id: string, action: () => Promise<string | null>, describe: (error: unknown) => string) => {
    setBusyId(id);
    setMessage(null);
    try {
      const text = await action();
      if (text) setMessage({ text, isError: false });
    } catch (err) {
      setMessage({ text: describe(err), isError: true });
    }
    setBusyId(null);
  };

  return (
    <div>
      {message && (
        <p role={message.isError ? 'alert' : 'status'} className={`ops-message ${message.isError ? 'ops-message--error' : 'ops-message--success'}`} style={{ marginBottom: 'var(--ro-space-3)' }}>
          {message.text}
        </p>
      )}
      <SessionOrderRoundsList
        orders={orders}
        onCancelItem={onCancelItem}
        servableItemIds={servableIds}
        isBusy={busyId !== null}
        onServeItem={(order, item) => void run(item.id, async () => {
          await serveOrderItem(branchId, { diningSessionId: sessionId, orderId: order.id, itemId: item.id });
          await onChanged();
          return null;
        }, (err) => (err instanceof ApiError && err.status === 409 ? 'Ürünün durumu değişmiş; masa bilgilerini yenileyin.' : 'Ürün servis edildi olarak işaretlenemedi.'))}
        onReprintOrder={canPrint ? (order) => void run(order.id, async () => {
          await reprintOrder(branchId, order.id, keyFor(order.id));
          reset();
          return `Tur ${order.roundNumber} fişi yeniden yazdırılıyor.`;
        }, printRequestError) : undefined}
      />
    </div>
  );
};
