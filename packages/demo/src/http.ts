import type { DemoState } from './state';
import { newId } from './state';

export type DemoApp = 'order' | 'ops' | 'admin' | 'platform';

/** Bu tarayıcıdaki uygulamanın açık oturumu. Uygulamalar birbirinin oturumunu görmez. */
export interface DemoIdentity { userId?: string; role?: string; email?: string; branchId?: string | null; diningSessionId?: string }

export interface DemoRequest {
  state: DemoState;
  identity: DemoIdentity;
  params: string[];
  query: URLSearchParams;
  /** Demo gövdeleri yalnızca kendi ekranlarımızdan gelir; alanları kullanan uç denetler. */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  body: any;
  ifMatch: string | null;
  idempotencyKey: string | null;
  orderOrigin: string;
}

export class DemoHttpError extends Error {
  constructor(public readonly status: number, public readonly detail: string, public readonly errorCode?: string, public readonly title = 'Demo') {
    super(detail);
  }
}

export interface RawBody { contentType: string; text: string }
export const raw = (contentType: string, text: string): RawBody => ({ contentType, text });
export const isRaw = (value: unknown): value is RawBody => typeof value === 'object' && value !== null && 'contentType' in value && 'text' in value;

export type Handler = (request: DemoRequest) => unknown;
export interface Route { method: string; pattern: RegExp; handle: Handler }

// Yoldaki her yıldız bir parçadır ve sırayla `params` içine düşer.
export function route(method: string, path: string, handle: Handler): Route {
  return { method, pattern: new RegExp(`^/api/v1${path.replace(/\*/g, '([^/]+)')}$`), handle };
}

export const notFound = (what = 'Kayıt'): DemoHttpError => new DemoHttpError(404, `${what} bulunamadı.`);

export function find<T extends { id: string }>(list: T[], id: string | undefined, what?: string): T {
  const found = list.find((x) => x.id === id);
  if (!found) throw notFound(what);
  return found;
}

/** Başka sekmede değişmiş kaydın üzerine yazılmaz; her değişiklik kayda yeni sürüm verir. */
export function touch(entity: { concurrencyToken: string; updatedAtUtc?: string | null }, request: DemoRequest): void {
  const expected = request.ifMatch ?? request.body?.concurrencyToken;
  if (expected && expected !== entity.concurrencyToken) throw new DemoHttpError(409, 'Kayıt bu sırada değişti. Yenileyip tekrar deneyin.', 'CONCURRENCY_CONFLICT');
  bump(entity);
}

export function bump(entity: { concurrencyToken: string; updatedAtUtc?: string | null }): void {
  entity.concurrencyToken = newId();
  entity.updatedAtUtc = new Date().toISOString();
}

export function omit<T extends object, K extends keyof T>(source: T, ...keys: K[]): Omit<T, K> {
  const copy = { ...source };
  for (const key of keys) delete copy[key];
  return copy;
}

export const bySortOrder = (a: { sortOrder: number }, b: { sortOrder: number }): number => a.sortOrder - b.sortOrder;
