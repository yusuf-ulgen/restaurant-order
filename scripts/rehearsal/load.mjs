import http from 'node:http';
import { openTable, orderBody, placeOrder } from './scenario.mjs';

export function summarize(samples) {
  const times = samples.map((s) => s.ms).sort((a, b) => a - b);
  const at = (q) => Math.round(times[Math.min(times.length - 1, Math.floor(times.length * q))] ?? 0);
  return { requests: samples.length, failed: samples.filter((s) => s.failed).length, p50: at(0.5), p95: at(0.95), p99: at(0.99), max: at(1) };
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Yoğun akşam servisi. Bütün masalar aynı anda doludur; her masa menüyü açar, sipariş verir, siparişini ve hesabını izler.
 * Her şubede bir garson ekranı salonu, bir mutfak ekranı fişleri tarar. Gerçekte dakikalara yayılan bekleme saniyelere
 * indirilmiştir; ölçülen yük, aynı masa sayısının gerçek yükünün üstündedir.
 */
export async function runServiceLoad({ connect, restaurant, seconds = 60, thinkMs = 2000 }) {
  const agent = new http.Agent({ keepAlive: true, maxSockets: 400 });
  const samples = { menu: [], order: [], follow: [], staff: [] };
  const errors = new Map();
  const stopAt = Date.now() + seconds * 1000;
  const record = (kind, response, expected = [200]) => {
    const failed = !expected.includes(response.status);
    samples[kind].push({ ms: response.ms, failed });
    if (failed) { const key = `${kind} ${response.status} ${response.error ?? response.json?.detail ?? ''}`; errors.set(key, (errors.get(key) ?? 0) + 1); }
    return response;
  };

  const guests = restaurant.venues.flatMap((venue, v) => venue.tables.map((table) => ({ venue, table, ip: `10.${50 + v}.${Math.floor(table.number / 250)}.${(table.number % 250) + 1}` })));
  const customers = guests.map(async ({ venue, table, ip }) => {
    await wait(Math.random() * thinkMs);
    const { guest } = await openTable({ ...connect('order'), clientIp: ip, agent }, table);
    while (Date.now() < stopAt) {
      const menu = record('menu', await guest.send('GET', `/api/v1/catalog/branches/${venue.branchId}/runtime-menu`));
      await wait(Math.random() * thinkMs);
      const picks = [0, 1].map(() => venue.items[Math.floor(Math.random() * venue.items.length)]);
      record('order', await placeOrder(guest, orderBody([...new Set(picks)], menu.json?.pricingPolicyFingerprint)), [201]);
      for (const path of ['/api/v1/customer/orders', '/api/v1/customer/bill']) {
        await wait(Math.random() * thinkMs);
        record('follow', await guest.send('GET', path));
      }
    }
  });

  const staff = restaurant.venues.flatMap((venue) => [`/api/v1/floor/branches/${venue.branchId}/status`, `/api/v1/kds/branches/${venue.branchId}/tickets?queue=Kitchen`].map(async (path) => {
    while (Date.now() < stopAt) { record('staff', await restaurant.admin.send('GET', path)); await wait(1000); }
  }));

  const started = Date.now();
  await Promise.all([...customers, ...staff]);
  agent.destroy();
  const elapsed = (Date.now() - started) / 1000;
  const all = Object.values(samples).flat();
  return {
    seconds: Math.round(elapsed), tables: guests.length, requestsPerSecond: Math.round(all.length / elapsed), ordersPerMinute: Math.round(samples.order.length / elapsed * 60),
    total: summarize(all), ...Object.fromEntries(Object.entries(samples).map(([kind, list]) => [kind, summarize(list)])), errors: Object.fromEntries(errors),
  };
}

const mark = (responses, expected) => summarize(responses.map((r) => ({ ms: r.ms, failed: r.status !== expected })));

async function seatGuests(connect, venues, agent, network) {
  const guests = [];
  for (const [v, venue] of venues.entries()) {
    for (const table of venue.tables) guests.push((await openTable({ ...connect('order'), clientIp: `10.${network}.${v}.${table.number}`, agent }, table)).guest);
  }
  return guests;
}

/** Bir şubenin bütün masaları aynı anda sipariş verir. */
export async function runOrderBurst({ connect, restaurant, rounds = 5 }) {
  const venue = restaurant.venues[0];
  const agent = new http.Agent({ keepAlive: true, maxSockets: 200 });
  const guests = await seatGuests(connect, [venue], agent, 90);
  const menu = await guests[0].get(`/api/v1/catalog/branches/${venue.branchId}/runtime-menu`);
  const body = orderBody([venue.items[0]], menu.pricingPolicyFingerprint);
  const alone = [];
  for (let i = 0; i < 10; i++) alone.push(await placeOrder(guests[0], body));
  const together = [];
  for (let i = 0; i < rounds; i++) together.push(...await Promise.all(guests.map((guest) => placeOrder(guest, body))));
  agent.destroy();
  return { concurrent: guests.length, alone: mark(alone, 201), together: mark(together, 201) };
}

/**
 * Faz 9'dan devreden soru (R13): yeniden bağlanan ekranların eşitleme isteği olay tablosuna `SHARE` kilidi alır ve o an
 * yazan herkesi bekletir. Yayından sonra bütün ekranlar aynı anda bağlanır; burada her masa durmadan eşitler, bir
 * şube sipariş vermeyi sürdürür. Sipariş süresi eşitleme olmadan ve eşitleme altında karşılaştırılır.
 */
export async function runReconnectStorm({ connect, restaurant, seconds = 15 }) {
  const agent = new http.Agent({ keepAlive: true, maxSockets: 400 });
  const ordering = await seatGuests(connect, restaurant.venues.slice(0, 1), agent, 91);
  const syncing = await seatGuests(connect, restaurant.venues, agent, 92);
  const venue = restaurant.venues[0];
  const menu = await ordering[0].get(`/api/v1/catalog/branches/${venue.branchId}/runtime-menu`);
  const body = orderBody([venue.items[0]], menu.pricingPolicyFingerprint);

  const phase = async (withSync) => {
    const until = Date.now() + seconds * 1000;
    const loop = async (guest, action, pause) => { const list = []; await wait(Math.random() * pause); while (Date.now() < until) { list.push(await action(guest)); await wait(pause); } return list; };
    const orders = Promise.all(ordering.map((guest) => loop(guest, (g) => placeOrder(g, body), 1000)));
    const syncs = withSync ? Promise.all(syncing.map((guest) => loop(guest, (g) => g.send('GET', '/api/v1/events/sync?since_sequence=0&limit=50'), 1000))) : Promise.resolve([]);
    return { orders: mark((await orders).flat(), 201), syncs: mark((await syncs).flat(), 200) };
  };
  const quiet = await phase(false);
  const storm = await phase(true);
  agent.destroy();
  return { syncingClients: syncing.length, syncsPerSecond: Math.round(storm.syncs.requests / seconds), ordersQuiet: quiet.orders, ordersDuringStorm: storm.orders, syncs: storm.syncs };
}
