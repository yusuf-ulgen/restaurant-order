import type { EventEnvelope } from '@restaurant-order/contracts';
import type { DemoIdentity } from './http';
import { newId } from './state';
import type { DemoStore } from './store';

const END = '\u001e';
const POLL_MS = 10_000;
const PUBLIC_EVENTS = ['menu.item_availability_changed', 'catalog.policy_invalidated'];

/** Müşteri yalnızca kendi masasının olaylarını, personel şubesininkileri görür. */
export function isVisible(event: EventEnvelope<unknown>, identity: DemoIdentity): boolean {
  if (identity.role) return !identity.branchId || event.branch_id === identity.branchId;
  const data = event.data as Record<string, unknown>;
  return PUBLIC_EVENTS.includes(event.event_type) || [data.dining_session_id, data.source_session_id, data.target_session_id].includes(identity.diningSessionId);
}

interface Connection { since: number; outbox: string[]; isStarted: boolean; wake?: () => void }

/**
 * SignalR istemcisinin konuştuğu uzun yoklama (long polling) protokolü. Ekranların canlı bağlantı kodu değişmeden çalışır:
 * başka sekmedeki değişiklik depodan duyulur ve bekleyen yoklamaya yanıt olarak verilir.
 */
export class DemoHub {
  private readonly connections = new Map<string, Connection>();

  constructor(private readonly store: DemoStore, private readonly identity: () => DemoIdentity) {
    store.subscribe(() => void this.publish());
  }

  async handle(method: string, url: URL, init: RequestInit): Promise<Response> {
    if (url.pathname.endsWith('/negotiate')) return this.negotiate();
    const id = url.searchParams.get('id') ?? '';
    const connection = this.connections.get(id);
    if (!connection) return new Response(null, { status: 404 });
    if (method === 'DELETE') {
      this.connections.delete(id);
      connection.wake?.();
      return new Response(null, { status: 202 });
    }
    if (method === 'POST') {
      if (String(init.body ?? '').includes('"protocol"')) this.send(connection, '{}');
      return new Response('', { status: 200 });
    }
    return this.poll(id, connection, init.signal ?? null);
  }

  private async negotiate(): Promise<Response> {
    const { state } = await this.store.read();
    const id = newId();
    this.connections.set(id, { since: state.sequence, outbox: [], isStarted: false });
    return new Response(JSON.stringify({ connectionId: id, connectionToken: id, negotiateVersion: 1, availableTransports: [{ transport: 'LongPolling', transferFormats: ['Text'] }] }), {
      headers: { 'Content-Type': 'application/json' },
    });
  }

  private send(connection: Connection, message: string): void {
    connection.outbox.push(message + END);
    connection.wake?.();
  }

  private async poll(id: string, connection: Connection, signal: AbortSignal | null): Promise<Response> {
    // Protokol gereği ilk yoklama hemen döner ve bağlantının kurulduğunu bildirir.
    if (!connection.isStarted) {
      connection.isStarted = true;
      return new Response('', { status: 200 });
    }
    if (connection.outbox.length === 0) {
      await new Promise<void>((resolve) => {
        const timer = setTimeout(() => this.send(connection, '{"type":6}'), POLL_MS);
        connection.wake = () => {
          clearTimeout(timer);
          resolve();
        };
        signal?.addEventListener('abort', connection.wake, { once: true });
      });
      connection.wake = undefined;
    }
    if (signal?.aborted) throw new DOMException('Yoklama iptal edildi.', 'AbortError');
    if (!this.connections.has(id)) return new Response(null, { status: 204 });
    return new Response(connection.outbox.splice(0).join(''), { status: 200 });
  }

  private async publish(): Promise<void> {
    if (this.connections.size === 0) return;
    const { state } = await this.store.read();
    for (const connection of this.connections.values()) {
      // Veriler sıfırlanınca sıra baştan başlar.
      if (connection.since > state.sequence) connection.since = 0;
      const fresh = state.events.filter((e) => e.sequence_number > connection.since && isVisible(e, this.identity()));
      connection.since = state.sequence;
      for (const event of fresh) this.send(connection, JSON.stringify({ type: 1, target: 'ReceiveEvent', arguments: [JSON.stringify(event)] }));
    }
  }
}
