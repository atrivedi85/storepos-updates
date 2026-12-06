// Drag to re-order, for a grid of cards or a list. Works with a mouse (press and move) and with a finger (press and hold, then move).
// Shows a coloured marker where the dragged things will land. The caller decides what to do on drop.
import { el } from './util';

export interface DragOpts {
  container: HTMLElement;          // the box holding the items (made position:relative)
  scroller: HTMLElement;           // the box that scrolls (often the same)
  itemSel: string;                 // CSS selector of one item
  grid: boolean;                   // true: items sit side by side (marker is a vertical bar); false: a list (marker is a horizontal bar)
  /** Which item numbers move when item `i` is dragged (e.g. the whole selection). Return [] to refuse. */
  dragSet(i: number): number[];
  /** Dropped: move `from` so they come before item number `to` (to = count means "at the end"). */
  onDrop(from: number[], to: number): void;
  onStart?(i: number): void;
}

const MOVE_PX = 6;
const HOLD_MS = 380;

export function enableDragSort(o: DragOpts): () => void {
  const c = o.container;
  c.style.position = 'relative';
  let marker: HTMLElement | null = null;
  let st: null | {
    id: number; x0: number; y0: number; touch: boolean; i: number; item: HTMLElement; started: boolean;
    timer: number; ghost?: HTMLElement; set: number[]; to: number; x: number; y: number; raf: number;
  } = null;

  const items = () => [...c.querySelectorAll<HTMLElement>(o.itemSel)];

  const clearMarker = () => { marker?.remove(); marker = null; items().forEach((n) => n.classList.remove('drag-src')); };

  function targetAt(x: number, y: number): number {
    const list = items();
    if (!list.length) return 0;
    let best = -1, bestD = Infinity, before = true;
    list.forEach((n, k) => {
      const r = n.getBoundingClientRect();
      const dx = x < r.left ? r.left - x : x > r.right ? x - r.right : 0;
      const dy = y < r.top ? r.top - y : y > r.bottom ? y - r.bottom : 0;
      // rows matter more than columns in a grid
      const d = o.grid ? dy * 4 + dx : dy * 4 + dx;
      if (d < bestD) { bestD = d; best = k; before = o.grid ? x < r.left + r.width / 2 : y < r.top + r.height / 2; }
    });
    return before ? best : best + 1;
  }

  function showMarker(to: number) {
    const list = items();
    if (!marker) { marker = el('div', 'drop-marker' + (o.grid ? '' : ' h')); c.appendChild(marker); }
    if (!list.length) return;
    const after = to >= list.length;
    const n = list[after ? list.length - 1 : to];
    const left = n.offsetLeft, top = n.offsetTop, w = n.offsetWidth, h = n.offsetHeight;
    if (o.grid) {
      marker.style.left = `${(after ? left + w : left) - 8}px`; marker.style.top = `${top}px`; marker.style.height = `${h}px`; marker.style.width = '';
    } else {
      marker.style.left = `${left}px`; marker.style.width = `${w}px`; marker.style.top = `${(after ? top + h : top) - 4}px`; marker.style.height = '';
    }
  }

  function makeGhost(item: HTMLElement, count: number): HTMLElement {
    const g = item.cloneNode(true) as HTMLElement;
    const src = item.querySelectorAll('canvas'), dst = g.querySelectorAll('canvas');
    src.forEach((cv, k) => { const d = dst[k] as HTMLCanvasElement; d.width = cv.width; d.height = cv.height; d.getContext('2d')?.drawImage(cv, 0, 0); });
    g.classList.add('drag-ghost');
    g.style.width = `${item.offsetWidth}px`;
    if (count > 1) g.appendChild(el('span', 'drag-count', {}, String(count)));
    document.body.appendChild(g);
    return g;
  }

  function begin() {
    const s = st!;
    s.set = o.dragSet(s.i);
    if (!s.set.length) { cancel(); return; }
    s.started = true;
    o.onStart?.(s.i);
    s.ghost = makeGhost(s.item, s.set.length);
    const all = items();
    s.set.forEach((k) => all[k]?.classList.add('drag-src'));
    document.body.classList.add('org-dragging');
    if (s.touch) { try { navigator.vibrate?.(12); } catch { /* not available */ } }
    place(); loop();
  }

  function place() {
    const s = st!;
    if (!s.ghost) return;
    s.ghost.style.left = `${s.x - s.ghost.offsetWidth / 2}px`;
    s.ghost.style.top = `${s.y - s.ghost.offsetHeight / 2}px`;
    s.to = targetAt(s.x, s.y);
    showMarker(s.to);
  }

  // scroll while the finger/mouse is near the top or bottom edge
  function loop() {
    const s = st; if (!s || !s.started) return;
    const r = o.scroller.getBoundingClientRect();
    const edge = 56;
    let dy = 0;
    if (s.y < r.top + edge) dy = -Math.ceil((r.top + edge - s.y) / 4);
    else if (s.y > r.bottom - edge) dy = Math.ceil((s.y - (r.bottom - edge)) / 4);
    if (dy) { o.scroller.scrollTop += dy; place(); }
    s.raf = requestAnimationFrame(loop);
  }

  function cancel() {
    const s = st; if (!s) return;
    clearTimeout(s.timer); cancelAnimationFrame(s.raf);
    s.ghost?.remove(); clearMarker();
    document.body.classList.remove('org-dragging');
    window.removeEventListener('pointermove', onMove, true);
    window.removeEventListener('pointerup', onUp, true);
    window.removeEventListener('pointercancel', onCancel, true);
    document.removeEventListener('touchmove', stopScroll);
    st = null;
  }

  const stopScroll = (e: Event) => { if (st?.started && e.cancelable) e.preventDefault(); };

  function onMove(e: PointerEvent) {
    const s = st; if (!s || e.pointerId !== s.id) return;
    s.x = e.clientX; s.y = e.clientY;
    if (!s.started) {
      const far = Math.hypot(e.clientX - s.x0, e.clientY - s.y0) > (s.touch ? 10 : MOVE_PX);
      if (!far) return;
      if (s.touch) { cancel(); return; }      // the finger moved before the hold finished: it is a scroll
      begin();
    }
    if (s.started) { e.preventDefault(); place(); }
  }

  function onUp(e: PointerEvent) {
    const s = st; if (!s || e.pointerId !== s.id) return;
    const was = s.started, set = s.set, to = s.to;
    cancel();
    if (was) {
      // swallow the click that follows a drag
      const kill = (ev: Event) => { ev.stopPropagation(); ev.preventDefault(); };
      window.addEventListener('click', kill, { capture: true, once: true });
      setTimeout(() => window.removeEventListener('click', kill, true), 25);
      // dropping right where it already is does nothing
      const sorted = [...set].sort((a, b) => a - b);
      const contiguous = sorted.every((v, k) => k === 0 || v === sorted[k - 1] + 1);
      if (contiguous && to >= sorted[0] && to <= sorted[sorted.length - 1] + 1) return;
      o.onDrop(set, to);
    }
  }
  function onCancel(e: PointerEvent) { if (st && e.pointerId === st.id) cancel(); }

  function onDown(e: PointerEvent) {
    if (st || (e.pointerType === 'mouse' && e.button !== 0)) return;
    const t = e.target as HTMLElement;
    if (t.closest('button,input,select,textarea,a')) return;
    const item = t.closest(o.itemSel) as HTMLElement | null;
    if (!item || !c.contains(item)) return;
    const i = items().indexOf(item);
    const touch = e.pointerType !== 'mouse';
    st = { id: e.pointerId, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, touch, i, item, started: false, timer: 0, set: [], to: 0, raf: 0 };
    window.addEventListener('pointermove', onMove, true);
    window.addEventListener('pointerup', onUp, true);
    window.addEventListener('pointercancel', onCancel, true);
    if (touch) {
      document.addEventListener('touchmove', stopScroll, { passive: false });
      st.timer = window.setTimeout(() => { if (st && !st.started) begin(); }, HOLD_MS);
    }
  }

  const noMenu = (e: Event) => { if (st) e.preventDefault(); };
  c.addEventListener('pointerdown', onDown);
  c.addEventListener('contextmenu', noMenu);
  return () => { cancel(); c.removeEventListener('pointerdown', onDown); c.removeEventListener('contextmenu', noMenu); };
}
