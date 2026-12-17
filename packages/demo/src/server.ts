import { catalogRoutes } from './api/catalog';
import { customerRoutes } from './api/customer';
import { floorRoutes } from './api/floor';
import { managementRoutes } from './api/management';
import { operationsRoutes } from './api/operations';
import { platformRoutes } from './api/platform';
import { staffRoutes } from './api/staff';
import { DemoHttpError, DemoIdentity, isRaw, Route } from './http';
import { DemoHub, isVisible } from './realtime';
import { nowIso } from './state';
import { DemoStore, siblingOrigin } from './store';

const IDENTITY_KEY = 'ro_demo_identity';
const ROUTES: Route[] = [...customerRoutes, ...operationsRoutes, ...floorRoutes, ...catalogRoutes, ...managementRoutes, ...staffRoutes, ...platformRoutes];

export function readIdentity(): DemoIdentity {
  try {
    return JSON.parse(localStorage.getItem(IDENTITY_KEY) ?? '{}') as DemoIdentity;
  } catch {
    return {};
  }
}

export const writeIdentity = (identity: DemoIdentity): void => localStorage.setItem(IDENTITY_KEY, JSON.stringify(identity));

const json = (status: number, value: unknown): Response => new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json' } });

function failure(error: unknown): Response {
  if (!(error instanceof DemoHttpError)) {
    console.error('Demo isteği işlenemedi', error);
    return json(500, { title: 'Demo hatası', status: 500, detail: 'Demo bu isteği işleyemedi.' });
  }
  const { status, title, detail, errorCode } = error;
  return json(status, { status, title, detail, errorCode, extensions: { errorCode } });
}

/** Tarayıcıda çalışan API. Aynı sekmenin istekleri sırayla işlenir; başka sekmeyle çakışan yazma yeniden denenir. */
export class DemoServer {
  private queue: Promise<unknown> = Promise.resolve();
  private readonly hub: DemoHub;

  constructor(private readonly store: DemoStore) {
    this.hub = new DemoHub(store, readIdentity);
  }

  handles(url: URL): boolean {
    return url.origin === window.location.origin && /^\/(api|hubs)\//.test(url.pathname);
  }

  fetch(url: URL, init: RequestInit = {}): Promise<Response> {
    const method = (init.method ?? 'GET').toUpperCase();
    if (url.pathname.startsWith('/hubs/')) return this.hub.handle(method, url, init);
    const run = this.queue.then(() => this.respond(method, url, init));
    this.queue = run.catch(() => undefined);
    return run;
  }

  private async respond(method: string, url: URL, init: RequestInit): Promise<Response> {
    if (url.pathname === '/api/v1/events/sync') return this.sync(url);
    const path = decodeURI(url.pathname);
    const route = ROUTES.find((r) => r.method === method && r.pattern.test(path));
    if (!route) return json(404, { title: 'Bulunamadı', status: 404, detail: 'Bu özellik demo sürümünde yok.' });
    const headers = new Headers(init.headers);
    try {
      for (let attempt = 0; attempt < 5; attempt++) {
        const { revision, state } = await this.store.read();
        const identity = readIdentity();
        const before = JSON.stringify(identity);
        const result = route.handle({
          state, identity, params: route.pattern.exec(path)!.slice(1), query: url.searchParams, body: typeof init.body === 'string' && init.body ? JSON.parse(init.body) : {},
          ifMatch: headers.get('If-Match')?.replace(/"/g, '') ?? null, idempotencyKey: headers.get('Idempotency-Key'), orderOrigin: siblingOrigin('order') ?? window.location.origin,
        });
        // Yanıt, kayıt yazılmadan önce metne çevrilir; sonraki değişiklikler ona yansımaz.
        const response = result === undefined ? new Response(null, { status: 204 }) : isRaw(result) ? new Response(result.text, { headers: { 'Content-Type': result.contentType } }) : json(200, result);
        if (method !== 'GET' && !(await this.store.write(revision, state))) continue;
        if (JSON.stringify(identity) !== before) writeIdentity(identity);
        return response;
      }
      return json(409, { title: 'Çakışma', status: 409, detail: 'Kayıt başka sekmede değişiyor. Tekrar deneyin.' });
    } catch (error) {
      return failure(error);
    }
  }

  /** Kopan bağlantının kaçırdığı olaylar. İlk bağlantıda geçmiş gönderilmez; ekran zaten güncel veriyi okur. */
  private async sync(url: URL): Promise<Response> {
    const { state } = await this.store.read();
    const since = Number(url.searchParams.get('since_sequence') ?? 0);
    const events = since === 0 ? [] : state.events.filter((e) => e.sequence_number > since && isVisible(e, readIdentity()));
    return json(200, { events, latest_sequence_number: state.sequence, has_more: false, synced_at_utc: nowIso() });
  }
}
