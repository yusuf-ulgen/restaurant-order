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

const CONTROL = 'min-height:36px;padding:4px 12px;border-radius:6px;border:1px solid #b45309;background:#fff;color:#111827;font:inherit;cursor:pointer';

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
  if (app === 'ops') return [`PIN: ${DEMO_STAFF.filter((s) => s.pin).map((s) => `${s.label} ${s.pin}`).join(' · ')}`];
  if (app === 'platform') return [button('Süper Admin olarak gir', () => signIn(state, 'SuperAdmin'))];
  return [button('Restoran yöneticisi olarak gir', () => signIn(state, 'RestaurantAdmin')), button('Müdür olarak gir', () => signIn(state, 'BranchManager'))];
}

/** Sayfanın üstünde demo olduğunu söyler; girişi, ekranlar arası geçişi ve sıfırlamayı sunar. */
export async function mountBar(app: DemoApp, store: DemoStore): Promise<void> {
  const { state } = await store.read();
  const links = (Object.keys(APPS) as DemoApp[]).flatMap((name) => {
    const origin = name === app ? null : siblingOrigin(name);
    if (!origin) return [];
    const link = element('a', { href: origin, target: `demo-${name}`, textContent: APPS[name] });
    link.style.cssText = 'color:#7c2d12;font-weight:600;padding:8px 4px';
    return [link];
  });
  const reset = button('Verileri sıfırla', () => {
    if (!window.confirm('Demo verileri ilk hâline dönsün mü? Yaptığınız değişiklikler silinir.')) return;
    void store.reset().then(() => {
      writeIdentity({});
      window.location.assign('/');
    });
  });
  const bar = element('div', { id: 'demo-bar' }, [element('strong', { textContent: 'Demo' }), element('span', { textContent: 'Örnek veriler yalnızca bu tarayıcıda durur.' }), ...controls(app, state), ...links, reset]);
  bar.setAttribute('role', 'region');
  bar.setAttribute('aria-label', 'Demo araçları');
  bar.style.cssText = 'display:flex;flex-wrap:wrap;gap:4px 12px;align-items:center;padding:8px 16px;background:#fef3c7;color:#111827;font:14px/1.4 system-ui,sans-serif;border-bottom:1px solid #f59e0b';
  document.body.prepend(bar);
}
