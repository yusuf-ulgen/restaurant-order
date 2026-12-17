export interface FloatingParts {
  /** Kapalıyken görünen düğme. */
  launcher: HTMLElement;
  /** Açılınca düğmenin yerine gelen kutu. */
  panel: HTMLElement;
  /** Kutunun tutulup sürüklendiği başlığı. */
  handle: HTMLElement;
  closeButton: HTMLElement;
}

interface Point { x: number; y: number }

const POSITION_KEY = 'demo-panel-position';
const EDGE = 8;
/** Bundan kısa hareket tıklama sayılır; parmak titremesi düğmeyi açılmaz yapmaz. */
const DRAG_THRESHOLD = 5;
const KEY_STEP = 24;
const ARROWS: Record<string, Point> = { ArrowLeft: { x: -1, y: 0 }, ArrowRight: { x: 1, y: 0 }, ArrowUp: { x: 0, y: -1 }, ArrowDown: { x: 0, y: 1 } };

function readPosition(): Point | null {
  try {
    const { x, y } = JSON.parse(localStorage.getItem(POSITION_KEY) ?? '') as Point;
    return Number.isFinite(x) && Number.isFinite(y) ? { x, y } : null;
  } catch {
    return null;
  }
}

/** Parçaları sayfanın üstünde yüzdürür: açma, kapama, sürükleme ve yeri hatırlama. */
export function createFloating({ launcher, panel, handle, closeButton }: FloatingParts): HTMLElement {
  const root = document.createElement('div');
  root.style.cssText = 'position:fixed;z-index:1200;width:max-content;max-width:calc(100vw - 16px)';
  root.append(launcher, panel);
  panel.hidden = true;
  launcher.setAttribute('aria-expanded', 'false');

  // Varsayılan yer sağ alt köşedir; müşteri ekranının alt gezinme çubuğunu örtmez.
  let position = readPosition() ?? { x: Infinity, y: window.innerHeight - 136 };

  /** Ekranın dışında kalmayan en yakın yer. Saklanan yer değişmez; kutu kapanınca düğme eski yerine döner. */
  const visible = (): Point => {
    const { width, height } = root.getBoundingClientRect();
    const fit = (value: number, limit: number) => Math.max(EDGE, Math.min(value, limit - EDGE));
    return { x: fit(position.x, document.documentElement.clientWidth - width), y: fit(position.y, window.innerHeight - height) };
  };
  const place = () => {
    const { x, y } = visible();
    root.style.left = `${x}px`;
    root.style.top = `${y}px`;
  };
  const moveTo = (point: Point) => {
    position = point;
    position = visible();
    place();
  };
  const save = () => localStorage.setItem(POSITION_KEY, JSON.stringify(position));

  const toggle = (isOpen: boolean) => {
    panel.hidden = !isOpen;
    launcher.hidden = isOpen;
    launcher.setAttribute('aria-expanded', String(isOpen));
    place();
    (isOpen ? closeButton : launcher).focus({ preventScroll: true });
  };

  let wasDragged = false;
  const startDrag = (down: PointerEvent) => {
    wasDragged = false;
    if (down.button !== 0 || closeButton.contains(down.target as Node)) return;
    const start = visible();
    const move = (event: PointerEvent) => {
      const dx = event.clientX - down.clientX;
      const dy = event.clientY - down.clientY;
      if (!wasDragged && Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
      wasDragged = true;
      moveTo({ x: start.x + dx, y: start.y + dy });
    };
    const end = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
      if (wasDragged) save();
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
  };
  for (const grip of [launcher, handle]) {
    grip.style.touchAction = 'none';
    grip.style.userSelect = 'none';
    grip.addEventListener('pointerdown', startDrag);
  }

  launcher.addEventListener('click', () => {
    if (!wasDragged) toggle(true);
    wasDragged = false;
  });
  launcher.addEventListener('keydown', (event) => {
    const arrow = ARROWS[event.key];
    if (!arrow) return;
    event.preventDefault();
    const from = visible();
    moveTo({ x: from.x + arrow.x * KEY_STEP, y: from.y + arrow.y * KEY_STEP });
    save();
  });
  closeButton.addEventListener('click', () => toggle(false));
  panel.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') toggle(false);
  });
  window.addEventListener('resize', place);

  document.body.append(root);
  place();
  return root;
}
