import { createSeed } from './seed';
import { DemoState, STATE_VERSION } from './state';

const STATE_KEY = 'ro_demo_state';

export interface Snapshot { revision: number; state: DemoState }

interface Backend {
  get(): Promise<string | null>;
  /** Yalnızca kayıt okunduğundan beri değişmediyse yazar. */
  swap(expectedRevision: number, value: string): Promise<boolean>;
  onChange(listener: () => void): void;
}

const revisionOf = (text: string | null): number => (text ? Number(text.slice(0, text.indexOf('|'))) || 0 : 0);

const localBackend: Backend = {
  get: async () => localStorage.getItem(STATE_KEY),
  swap: async (expected, value) => {
    if (revisionOf(localStorage.getItem(STATE_KEY)) !== expected) return false;
    localStorage.setItem(STATE_KEY, value);
    return true;
  },
  onChange: (listener) => window.addEventListener('storage', (e) => {
    if (e.key === STATE_KEY || e.key === null) listener();
  }),
};

const SUBDOMAIN = /^(order|ops|admin|platform)\.(.+)$/;

/** Dört ekran `order.`, `ops.`, `admin.`, `platform.` adlarında yayındaysa kardeş adresini verir; değilse ekran tek başınadır. */
export function siblingOrigin(name: 'order' | 'ops' | 'admin' | 'platform', location: Pick<Location, 'protocol' | 'hostname' | 'port'> = window.location): string | null {
  const match = SUBDOMAIN.exec(location.hostname);
  return match && `${location.protocol}//${name}.${match[2]}${location.port ? `:${location.port}` : ''}`;
}

/**
 * Tarayıcı her alt adın verisini ayrı tutar. Ortak veri `order.` adresinde durur; diğer ekranlar ona gizli bir çerçeveyle
 * ulaşır. Böylece müşteri sekmesindeki sipariş mutfak sekmesine düşer.
 */
function hubBackend(origin: string): Promise<Backend> {
  return new Promise((resolve, reject) => {
    const frame = document.createElement('iframe');
    const waiting = new Map<number, (value: unknown) => void>();
    const listeners: (() => void)[] = [];
    let nextCall = 0;
    const call = <T>(message: Record<string, unknown>) => new Promise<T>((done) => {
      waiting.set(++nextCall, done as (value: unknown) => void);
      frame.contentWindow?.postMessage({ ...message, call: nextCall }, origin);
    });
    const timer = setTimeout(() => reject(new Error('Ortak demo verisine ulaşılamadı.')), 5000);
    window.addEventListener('message', ({ origin: from, source, data }) => {
      if (from !== origin || source !== frame.contentWindow || typeof data !== 'object' || data === null) return;
      if (data.type === 'ready') {
        clearTimeout(timer);
        resolve({
          get: () => call<string | null>({ type: 'get' }),
          swap: (expected, value) => call<boolean>({ type: 'swap', expected, value }),
          onChange: (listener) => listeners.push(listener),
        });
      } else if (data.type === 'changed') listeners.forEach((l) => l());
      else if (data.type === 'result') {
        waiting.get(data.call)?.(data.value);
        waiting.delete(data.call);
      }
    });
    frame.hidden = true;
    frame.title = 'Demo verisi';
    frame.src = `${origin}/demo-store.html`;
    document.body.append(frame);
  });
}

export class DemoStore {
  private readonly listeners = new Set<() => void>();

  constructor(private readonly backend: Backend = localBackend) {
    backend.onChange(() => this.notify());
  }

  static async open(app: string): Promise<DemoStore> {
    const origin = siblingOrigin('order');
    if (app === 'order' || !origin) return new DemoStore();
    return new DemoStore(await hubBackend(origin).catch(() => localBackend));
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify(): void {
    this.listeners.forEach((l) => l());
  }

  private static parse(text: string | null): Snapshot | null {
    if (!text) return null;
    try {
      const state = JSON.parse(text.slice(text.indexOf('|') + 1)) as DemoState;
      return state.version === STATE_VERSION ? { revision: revisionOf(text), state } : null;
    } catch {
      return null;
    }
  }

  async read(): Promise<Snapshot> {
    for (let attempt = 0; attempt < 5; attempt++) {
      const text = await this.backend.get();
      const snapshot = DemoStore.parse(text);
      if (snapshot) return snapshot;
      const state = createSeed();
      if (await this.write(revisionOf(text), state)) return { revision: revisionOf(text) + 1, state };
    }
    throw new Error('Demo verisi hazırlanamadı.');
  }

  async write(expectedRevision: number, state: DemoState): Promise<boolean> {
    const isSaved = await this.backend.swap(expectedRevision, `${expectedRevision + 1}|${JSON.stringify(state)}`);
    if (isSaved) this.notify();
    return isSaved;
  }

  async reset(): Promise<void> {
    const { revision } = await this.read();
    await this.write(revision, createSeed());
  }
}
