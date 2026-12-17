import { beforeEach, describe, expect, it } from 'vitest';
import { createFloating } from '../floating';

function mount() {
  document.body.innerHTML = '';
  const launcher = document.createElement('button');
  const panel = document.createElement('div');
  const handle = document.createElement('div');
  const closeButton = document.createElement('button');
  handle.append(closeButton);
  panel.append(handle);
  const root = createFloating({ launcher, panel, handle, closeButton });
  return { root, launcher, panel, handle, closeButton };
}

const pointer = (target: EventTarget, type: string, clientX: number, clientY: number) =>
  target.dispatchEvent(new MouseEvent(type, { clientX, clientY, button: 0, bubbles: true }));

function drag(target: HTMLElement, dx: number, dy: number) {
  pointer(target, 'pointerdown', 100, 100);
  pointer(window, 'pointermove', 100 + dx, 100 + dy);
  pointer(window, 'pointerup', 100 + dx, 100 + dy);
  target.click();
}

const at = (root: HTMLElement) => [parseFloat(root.style.left), parseFloat(root.style.top)];

// jsdom yerleşim hesaplamaz: görünen genişlik 0 olduğundan testlere ekran ölçüsü verilir.
Object.defineProperty(document.documentElement, 'clientWidth', { value: 1000, configurable: true });

describe('createFloating', () => {
  beforeEach(() => localStorage.clear());

  it('düğmeyle açılır, çarpıyla kapanır ve odağı taşır', () => {
    const { launcher, panel, closeButton } = mount();
    expect(panel.hidden).toBe(true);
    launcher.click();
    expect([panel.hidden, launcher.hidden, launcher.getAttribute('aria-expanded')]).toEqual([false, true, 'true']);
    expect(document.activeElement).toBe(closeButton);
    closeButton.click();
    expect([panel.hidden, launcher.hidden, launcher.getAttribute('aria-expanded')]).toEqual([true, false, 'false']);
    expect(document.activeElement).toBe(launcher);
  });

  it('Escape ile kapanır', () => {
    const { launcher, panel, closeButton } = mount();
    launcher.click();
    closeButton.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(panel.hidden).toBe(true);
  });

  it('sürüklenince taşınır, açılmaz ve yerini hatırlar', () => {
    const { root, launcher, panel } = mount();
    const [x, y] = at(root);
    drag(launcher, -300, -200);
    expect(at(root)).toEqual([x! - 300, y! - 200]);
    expect(panel.hidden).toBe(true);
    launcher.click();
    expect(panel.hidden).toBe(false);
    expect(at(mount().root)).toEqual([x! - 300, y! - 200]);
  });

  it('küçük titremeyi tıklama sayar', () => {
    const { root, launcher, panel } = mount();
    const before = at(root);
    drag(launcher, 2, 2);
    expect(at(root)).toEqual(before);
    expect(panel.hidden).toBe(false);
  });

  it('açık kutu başlığından taşınır, çarpıdan taşınmaz', () => {
    const { root, launcher, handle, closeButton } = mount();
    launcher.click();
    const [x, y] = at(root);
    drag(handle, -50, -50);
    expect(at(root)).toEqual([x! - 50, y! - 50]);
    drag(closeButton, -50, -50);
    expect(at(root)).toEqual([x! - 50, y! - 50]);
  });

  it('ekranın dışına çıkmaz ve bozuk kayıtta varsayılan yeri kullanır', () => {
    const { root, launcher } = mount();
    drag(launcher, -5000, -5000);
    expect(at(root)).toEqual([8, 8]);
    localStorage.setItem('demo-panel-position', 'bozuk');
    expect(at(mount().root)).toEqual([992, window.innerHeight - 136]);
  });

  it('ok tuşlarıyla taşınır', () => {
    const { root, launcher } = mount();
    const [x, y] = at(root);
    launcher.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft' }));
    launcher.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp' }));
    launcher.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' }));
    expect(at(root)).toEqual([x! - 24, y! - 24]);
  });
});
