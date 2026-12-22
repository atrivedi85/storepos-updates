import { DocTab, pdfjsLib } from './doc';
import { el } from './util';
import type { Box } from './types';

/** hooks implemented by the editor (annotations/forms/tools) */
export interface PageHooks {
  pageCreated(pv: PageView): void;
  pageLaidOut(pv: PageView): void;
  pageRendered(pv: PageView): void;
  cancelTouchEdit(): void;
}

const MAX_CANVAS_PIXELS = 24_000_000;
type Point = { x: number; y: number };
type ZoomAnchor = { page: PageView; point: Point; center: Point };
type Pinch = {
  ids: [number, number]; distance: number; zoom: number; anchor: ZoomAnchor;
  nextZoom: number;
};

export class PageView {
  el: HTMLDivElement;
  canvas: HTMLCanvasElement;
  textLayer: HTMLDivElement;
  searchLayer: HTMLDivElement;
  formLayer: HTMLDivElement;
  objLayer: HTMLDivElement;
  capLayer: HTMLDivElement;
  rendered = false;
  renderedKey = '';
  private task: any = null;
  private tl: any = null;
  private token = 0;
  visible = false;

  constructor(public view: DocView, public index: number) {
    this.el = el('div', 'page');
    this.el.dataset.page = String(index);
    this.canvas = el('canvas', 'pcanvas');
    this.textLayer = el('div', 'textLayer');
    this.searchLayer = el('div', 'layer searchLayer');
    this.formLayer = el('div', 'layer formLayer');
    this.objLayer = el('div', 'layer objLayer');
    this.capLayer = el('div', 'capLayer');
    this.el.append(this.canvas, this.searchLayer, this.textLayer, this.formLayer, this.objLayer, this.capLayer);
  }

  get tab() { return this.view.tab; }
  get info() { return this.tab.pages[this.index]; }
  get zoom() { return this.tab.zoom; }

  layout() {
    const z = this.zoom, { w, h } = this.info;
    this.el.style.width = `${w * z}px`;
    this.el.style.height = `${h * z}px`;
    this.el.style.setProperty('--total-scale-factor', String(z));
    this.el.style.setProperty('--scale-factor', String(z));
    for (const l of [this.searchLayer, this.formLayer, this.objLayer]) {
      l.style.width = `${w}px`; l.style.height = `${h}px`;
      l.style.transform = `scale(${z})`;
    }
    this.canvas.style.width = `${w * z}px`;
    this.canvas.style.height = `${h * z}px`;
    this.view.hooks.pageLaidOut(this);
  }

  /** client coords -> page coords at scale 1 (view space) */
  toPage(e: { clientX: number; clientY: number }) {
    const r = this.el.getBoundingClientRect();
    return { x: (e.clientX - r.left) / this.zoom, y: (e.clientY - r.top) / this.zoom };
  }

  async render() {
    const key = `${this.tab.version}:${this.zoom}:${window.devicePixelRatio}`;
    if (this.rendered && this.renderedKey === key) return;
    const token = ++this.token;
    this.task?.cancel?.();
    try {
      const page = await this.tab.getPage(this.index);
      if (token !== this.token) return;
      const dpr = window.devicePixelRatio || 1;
      let scale = this.zoom * dpr;
      const { w, h } = this.info;
      if (w * h * scale * scale > MAX_CANVAS_PIXELS) scale = Math.sqrt(MAX_CANVAS_PIXELS / (w * h));
      const vp = page.getViewport({ scale });
      const c = document.createElement('canvas');
      c.className = 'pcanvas';
      c.width = Math.floor(vp.width); c.height = Math.floor(vp.height);
      c.style.width = `${w * this.zoom}px`; c.style.height = `${h * this.zoom}px`;
      this.task = page.render({ canvas: c, viewport: vp, annotationMode: pdfjsLib.AnnotationMode.ENABLE_FORMS } as any);
      await this.task.promise;
      if (token !== this.token) return;
      this.canvas.replaceWith(c);
      this.canvas = c;
      this.rendered = true; this.renderedKey = key;
      // text layer
      this.textLayer.replaceChildren();
      const tvp = page.getViewport({ scale: this.zoom });
      this.tl = new pdfjsLib.TextLayer({ textContentSource: page.streamTextContent(), container: this.textLayer, viewport: tvp });
      await this.tl.render();
      this.view.hooks.pageRendered(this);
    } catch (e: any) {
      if (e?.name !== 'RenderingCancelledException') console.error('render error', e);
    }
  }

  release() {
    this.token++;
    this.task?.cancel?.();
    if (this.rendered) {
      this.canvas.width = 1; this.canvas.height = 1;
      this.textLayer.replaceChildren();
      this.rendered = false; this.renderedKey = '';
    }
  }

  setSearch(hits: { box: Box; cur: boolean }[]) {
    this.searchLayer.replaceChildren();
    for (const h of hits) {
      const d = el('div', 'hit' + (h.cur ? ' cur' : ''));
      d.style.cssText = `left:${h.box.x}px;top:${h.box.y}px;width:${h.box.w}px;height:${h.box.h}px`;
      this.searchLayer.appendChild(d);
    }
  }
}

export class DocView {
  root = el('div', 'docview');
  inner = el('div', 'docinner');
  pages: PageView[] = [];
  private io!: IntersectionObserver;
  onPageChange?: (page: number) => void;
  onZoomChange?: () => void;
  private scrollRaf = 0;
  private zoomTimer = 0;
  private pinch: Pinch | null = null;
  private multiTouch = false;
  private pinchFrame = 0;

  constructor(public tab: DocTab, public hooks: PageHooks) {
    this.root.appendChild(this.inner);
    this.root.addEventListener('scroll', () => {
      if (this.scrollRaf) return;
      this.scrollRaf = requestAnimationFrame(() => { this.scrollRaf = 0; this.updateCurrent(); });
    });
    this.root.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'touch' && (!e.isPrimary || this.multiTouch)) e.stopPropagation();
    }, true);
    this.root.addEventListener('touchstart', (e) => this.startPinch(e), { capture: true, passive: false });
    this.root.addEventListener('touchmove', (e) => this.movePinch(e), { capture: true, passive: false });
    this.root.addEventListener('touchend', (e) => this.endPinch(e), { capture: true, passive: false });
    this.root.addEventListener('touchcancel', (e) => this.endPinch(e), { capture: true, passive: false });
    this.root.addEventListener('wheel', (e) => {
      if (!e.ctrlKey || !e.deltaY || !this.pages.length || document.querySelector('.modal-bg')) return;
      e.preventDefault();
      const anchor = this.zoomAnchor({ x: e.clientX, y: e.clientY });
      if (!anchor) return;
      const delta = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 120 : 1);
      const factor = Math.exp(-Math.max(-120, Math.min(120, delta)) / 500);
      this.zoomTo(this.tab.zoom * factor, anchor);
    }, { passive: false });
  }

  build() {
    this.clearPinch();
    this.io?.disconnect();
    this.inner.replaceChildren();
    this.pages = [];
    this.io = new IntersectionObserver((entries) => {
      for (const en of entries) {
        const pv = this.pages[Number((en.target as HTMLElement).dataset.page)];
        if (!pv) continue;
        pv.visible = en.isIntersecting;
        if (en.isIntersecting) pv.render(); else pv.release();
      }
    }, { root: this.root, rootMargin: '900px 0px' });
    this.applyZoomMode();
    for (let i = 0; i < this.tab.pages.length; i++) {
      const pv = new PageView(this, i);
      this.pages.push(pv);
      this.inner.appendChild(pv.el);
      this.hooks.pageCreated(pv);
      pv.layout();
      this.io.observe(pv.el);
    }
  }

  applyZoomMode() {
    const t = this.tab;
    if (typeof t.zoomMode === 'number') { t.zoom = t.zoomMode; return; }
    const info = t.pages[Math.min(t.currentPage, t.pages.length - 1)] || { w: 612, h: 792 };
    const availW = Math.max(100, this.root.clientWidth - (this.root.clientWidth <= 600 ? 16 : 48));
    const availH = Math.max(100, this.root.clientHeight - 36);
    // phones: fit the widest page, so a landscape page among portrait ones does not push the others sideways
    const fitW = document.documentElement.classList.contains('mob') ? Math.max(...t.pages.map((p) => p.w)) : info.w;
    t.zoom = t.zoomMode === 'fitwidth' ? availW / fitW : Math.min(availW / info.w, availH / info.h);
    t.zoom = Math.max(0.1, Math.min(6, t.zoom));
  }

  setZoom(mode: DocTab['zoomMode'], anchor?: ZoomAnchor) {
    const t = this.tab;
    const anchorPage = t.currentPage;
    const pv = this.pages[anchorPage];
    const frac = !anchor && pv ? (this.root.scrollTop - pv.el.offsetTop + 18) / Math.max(1, pv.el.offsetHeight) : 0;
    const previous = t.zoom;
    t.zoomMode = mode;
    this.applyZoomMode();
    if (!anchor || t.zoom !== previous) {
      for (const p of this.pages) { p.layout(); p.rendered = false; p.renderedKey = ''; }
      clearTimeout(this.zoomTimer);
      this.zoomTimer = window.setTimeout(() => this.pages.forEach((p) => p.visible && p.render()), 120);
    }
    if (anchor) {
      const rect = anchor.page.el.getBoundingClientRect();
      this.root.scrollLeft += rect.left + anchor.point.x * t.zoom - anchor.center.x;
      this.root.scrollTop += rect.top + anchor.point.y * t.zoom - anchor.center.y;
    } else if (pv) {
      this.root.scrollTop = pv.el.offsetTop - 18 + frac * pv.el.offsetHeight;
    }
  }

  private documentTouches(e: TouchEvent) {
    return Array.from(e.touches).filter((touch) => this.root.contains(touch.target as Node));
  }

  private zoomAnchor(center: Point): ZoomAnchor | null {
    const page = this.pages.find(({ el }) => {
      const rect = el.getBoundingClientRect();
      return rect.top <= center.y && center.y <= rect.bottom;
    }) || this.pages[this.tab.currentPage];
    return page ? { page, point: page.toPage({ clientX: center.x, clientY: center.y }), center } : null;
  }

  private startPinch(e: TouchEvent) {
    const [first, second] = this.documentTouches(e);
    if (!second) return;
    e.preventDefault();
    if (this.multiTouch) return;
    this.multiTouch = true;
    this.hooks.cancelTouchEdit();
    window.getSelection()?.removeAllRanges();
    const center = { x: (first.clientX + second.clientX) / 2, y: (first.clientY + second.clientY) / 2 };
    const anchor = this.zoomAnchor(center);
    if (!anchor) return;
    const zoom = this.tab.zoom;
    this.pinch = {
      ids: [first.identifier, second.identifier],
      distance: Math.max(1, Math.hypot(first.clientX - second.clientX, first.clientY - second.clientY)),
      zoom,
      nextZoom: zoom,
      anchor,
    };
    this.root.classList.add('pinching');
  }

  private movePinch(e: TouchEvent) {
    if (!this.multiTouch) return;
    e.preventDefault();
    const p = this.pinch;
    if (!p) return;
    const touches = this.documentTouches(e);
    const first = touches.find((touch) => touch.identifier === p.ids[0]);
    const second = touches.find((touch) => touch.identifier === p.ids[1]);
    if (!first || !second) return;
    const distance = Math.hypot(first.clientX - second.clientX, first.clientY - second.clientY);
    p.nextZoom = p.zoom * distance / p.distance;
    p.anchor.center = { x: (first.clientX + second.clientX) / 2, y: (first.clientY + second.clientY) / 2 };
    if (!this.pinchFrame) this.pinchFrame = requestAnimationFrame(() => this.applyPinch());
  }

  private applyPinch() {
    this.pinchFrame = 0;
    const p = this.pinch;
    if (p) this.zoomTo(p.nextZoom, p.anchor);
  }

  private zoomTo(zoom: number, anchor: ZoomAnchor) {
    const previous = this.tab.zoom;
    this.setZoom(Math.min(6, Math.max(0.1, zoom)), anchor);
    if (this.tab.zoom !== previous) this.onZoomChange?.();
  }

  private endPinch(e: TouchEvent) {
    if (!this.multiTouch) return;
    e.preventDefault();
    const touches = this.documentTouches(e);
    if (this.pinch && !this.pinch.ids.every((id) => touches.some((touch) => touch.identifier === id))) {
      if (this.pinchFrame) { cancelAnimationFrame(this.pinchFrame); this.applyPinch(); }
      this.pinch = null;
      this.root.classList.remove('pinching');
    }
    if (!touches.length) this.clearPinch();
  }

  private clearPinch() {
    cancelAnimationFrame(this.pinchFrame);
    this.pinchFrame = 0;
    this.pinch = null;
    this.multiTouch = false;
    this.root.classList.remove('pinching');
  }

  refit() {
    if (typeof this.tab.zoomMode !== 'number') this.setZoom(this.tab.zoomMode);
  }

  updateCurrent() {
    const mid = this.root.scrollTop + this.root.clientHeight * 0.35;
    let cur = 0;
    for (const p of this.pages) {
      if (p.el.offsetTop - 7 <= mid) cur = p.index; else break;
    }
    if (cur !== this.tab.currentPage) {
      this.tab.currentPage = cur;
      this.onPageChange?.(cur);
    }
  }

  scrollToPage(i: number, y = 0) {
    const pv = this.pages[i];
    if (!pv) return;
    this.root.scrollTop = pv.el.offsetTop - 14 + y * this.tab.zoom;
    this.tab.currentPage = i;
    this.onPageChange?.(i);
  }

  scrollToBox(i: number, b: Box) {
    const pv = this.pages[i];
    if (!pv) return;
    const top = pv.el.offsetTop + b.y * this.tab.zoom;
    const view = this.root;
    if (top < view.scrollTop + 60 || top > view.scrollTop + view.clientHeight - 100) {
      view.scrollTop = top - view.clientHeight / 3;
    }
    const left = pv.el.offsetLeft + b.x * this.tab.zoom;
    if (left < view.scrollLeft || left > view.scrollLeft + view.clientWidth - 60) view.scrollLeft = left - view.clientWidth / 3;
  }

  destroy() {
    this.clearPinch();
    clearTimeout(this.zoomTimer);
    cancelAnimationFrame(this.scrollRaf);
    this.io?.disconnect();
    this.root.remove();
  }
}
