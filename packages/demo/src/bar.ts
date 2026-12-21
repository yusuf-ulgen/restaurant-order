import { createFloating } from './floating';
import type { DemoApp } from './http';
import { DEMO_STAFF } from './seed';
import { writeIdentity } from './server';
import type { DemoState } from './state';
import { DemoStore, siblingOrigin } from './store';

const APPS: Record<DemoApp, string> = { order: 'Müşteri', ops: 'Garson ve mutfak', admin: 'Yönetim', platform: 'Süper Admin' };

function element<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, children: (Node | string)[] = []): HTMLElementTagNameMap[K] {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

const INK = '#211b22';
const CONTROL = `width:100%;min-height:40px;padding:6px 12px;border-radius:8px;border:1px solid #d8dbd2;background:#f6f7f3;color:${INK};font:inherit;font-weight:600;cursor:pointer;box-sizing:border-box`;

function button(text: string, onClick: () => void): HTMLButtonElement {
  const node = element('button', { type: 'button', textContent: text, onclick: onClick });
  node.style.cssText = CONTROL;
  return node;
}

/** Yönetim ve platform ekranlarında parola yerine tek tıkla giriş. */
function signIn(state: DemoState, role: string): void {
  const member = state.staff.find((s) => s.role === role);
  writeIdentity(member ? { userId: member.userId, role, email: member.email, branchId: member.branchId } : { userId: 'demo-super-admin', role: 'SuperAdmin', email: 'super@demo.local' });
  window.location.reload();
}

function tablePicker(state: DemoState): HTMLSelectElement {
  const options = state.tables.filter((t) => t.isActive && t.branchId === state.branches[0]!.id).map((t) => {
    const isBusy = state.sessions.some((s) => s.tableId === t.id && s.status !== 'Closed');
    return element('option', { value: t.qrVersion > 1 ? `${t.publicCode}.v${t.qrVersion}` : t.publicCode, textContent: `${t.name}${isBusy ? ' (dolu)' : ''}` });
  });
  const select = element('select', { onchange: () => select.value && window.location.assign(`/q/${select.value}`) }, [element('option', { value: '', textContent: 'QR okutmuş gibi masa seç…' }), ...options]);
  select.setAttribute('aria-label', 'Demo masası seç');
  select.style.cssText = CONTROL;
  return select;
}

function controls(app: DemoApp, state: DemoState): (Node | string)[] {
  if (app === 'order') return [tablePicker(state)];
  if (app === 'ops') {
    const pins = element('ul', {}, DEMO_STAFF.filter((s) => s.pin).map((s) => element('li', { textContent: `${s.label} ${s.pin}` })));
    pins.setAttribute('aria-label', 'Personel PIN kodları');
    pins.style.cssText = 'list-style:none;margin:0;padding:0;display:grid;grid-template-columns:1fr 1fr;gap:4px 12px;font-weight:600';
    return [pins];
  }
  if (app === 'platform') return [button('Süper Admin olarak gir', () => signIn(state, 'SuperAdmin'))];
  return [button('Restoran yöneticisi olarak gir', () => signIn(state, 'RestaurantAdmin')), button('Müdür olarak gir', () => signIn(state, 'BranchManager'))];
}

/** Yüzen “Demo” düğmesi: basılınca girişi, ekranlar arası geçişi ve sıfırlamayı sunan kutu açılır. */
export async function mountBar(app: DemoApp, store: DemoStore): Promise<void> {
  const { state } = await store.read();
  const links = (Object.keys(APPS) as DemoApp[]).flatMap((name) => {
    const origin = name === app ? null : siblingOrigin(name);
    if (!origin) return [];
    const link = element('a', { href: origin, target: `demo-${name}`, textContent: APPS[name] });
    link.style.cssText = 'color:#5b2453;font-weight:600;padding:8px 0';
    return [link];
  });
  const reset = button('Verileri sıfırla', () => {
    if (!window.confirm('Demo verileri ilk hâline dönsün mü? Yaptığınız değişiklikler silinir.')) return;
    void store.reset().then(() => {
      writeIdentity({});
      window.location.assign('/');
    });
  });
  const launcher = element('button', { type: 'button', title: 'Tıklayınca açılır, sürükleyince taşınır' }, ['Demo']);
  launcher.setAttribute('aria-controls', 'demo-bar');
  launcher.style.cssText = 'width:60px;height:60px;padding:0;border-radius:50%;border:3px solid #fff;background:#1d63d8;color:#fff;font:700 14px/1 system-ui,sans-serif;box-shadow:0 6px 18px rgba(16,38,80,.4);cursor:grab';

  const closeButton = element('button', { type: 'button', textContent: '×', title: 'Kapat' });
  closeButton.setAttribute('aria-label', 'Demo araçlarını kapat');
  closeButton.style.cssText = `width:44px;height:44px;border:0;border-radius:8px;background:transparent;color:${INK};font:400 26px/1 system-ui,sans-serif;cursor:pointer`;

  const handle = element('div', { title: 'Sürükleyerek taşıyın' }, [element('strong', { textContent: 'Demo' }), closeButton]);
  handle.style.cssText = 'display:flex;align-items:center;justify-content:space-between;padding:2px 4px 2px 16px;background:#ecede8;border-bottom:1px solid #d8dbd2;cursor:grab';

  const content = element('div', {}, [element('span', { textContent: 'Örnek veriler yalnızca bu tarayıcıda durur.' }), ...controls(app, state)]);
  if (links.length > 0) {
    const others = element('nav', {}, links);
    others.setAttribute('aria-label', 'Diğer demo ekranları');
    others.style.cssText = 'display:flex;flex-wrap:wrap;gap:0 16px';
    content.append(others);
  }
  content.append(reset);
  content.style.cssText = 'display:grid;gap:10px;padding:14px 16px 16px;overflow-y:auto;min-height:0';

  const box = element('div', {}, [handle, content]);
  box.style.cssText = `display:flex;flex-direction:column;width:300px;max-width:100%;max-height:calc(100vh - 16px);overflow:hidden;border-radius:14px;background:#fff;color:${INK};font:14px/1.4 system-ui,sans-serif;box-shadow:0 24px 48px -20px rgba(33,27,34,.45);border:1px solid #d8dbd2`;
  // Gizleme dıştaki öğededir: kutunun kendi display değeri hidden özniteliğini ezerdi.
  const panel = element('div', { id: 'demo-bar' }, [box]);
  panel.setAttribute('role', 'region');
  panel.setAttribute('aria-label', 'Demo araçları');
  createFloating({ launcher, panel, handle, closeButton });
}
