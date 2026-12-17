import { mountBar } from './bar';
import type { DemoApp } from './http';
import { DemoServer } from './server';
import { DemoStore } from './store';

/**
 * Sunucusuz demo: `/api` ve `/hubs` istekleri ağa çıkmaz, bu tarayıcıdaki örnek verilerle yanıtlanır.
 * Ekran çizilmeden önce çağrılır. Yalnızca `VITE_DEMO_MODE=1` ile derlenen sürümde bulunur.
 */
export async function startDemo(app: DemoApp): Promise<void> {
  const store = await DemoStore.open(app);
  const server = new DemoServer(store);
  const network = window.fetch.bind(window);
  window.fetch = (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input, window.location.href);
    return server.handles(url) ? server.fetch(url, init) : network(input, init);
  };
  await mountBar(app, store);
}
