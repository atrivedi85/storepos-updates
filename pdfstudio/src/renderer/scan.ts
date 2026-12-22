// Camera scanner: take photos of paper (or pick photos), straighten + clean them up, and turn them into a PDF.
// Flow per page: camera (or photo) -> crop with 4 draggable corners (found automatically) -> filter -> Add page / Retake / Done.
import { PDFDocument } from 'pdf-lib';
import { el, esc, modal, toast } from './util';
import { icon } from './icons';
import { canvasFromImage, suggestScanCleanup } from './scan-ai';
import { insertItem, moveItems, pdfName, removeItem, scanName } from './mobile-logic';
import { enableDragSort } from './dragsort';
import { applyFilter, detectDocument, insetQuad, outputSize, warpPerspective, type Filter, type Img, type Pt, type Quad } from './imgproc';

export type ScanMode = 'scan' | 'photos';
export interface ScanHost { finish(bytes: Uint8Array, name: string, opts?: { searchable: boolean }): Promise<void> }

interface ScanPage { blob: Blob; w: number; h: number; thumb: string }

/** Black & White pages are saved as PNG: pure black/white text stays crisp (JPEG blurs the letter edges). */
const pageType = (f: Filter) => (f === 'bw' ? 'image/png' : 'image/jpeg');

// 1.2.9: sharper scans for printing. A Letter page is 3300 px tall at 300 dpi (was 2000 px, about 180 dpi).
const MAX_SRC = 4200;     // biggest side of a photo we keep while cropping
const MAX_OUT = 3300;     // biggest side of a finished page (300 dpi on Letter)
const JPEG_Q = 0.92;
const PHOTO_WAIT = 4000;  // ms we wait for the camera's full-resolution still before using the video frame
const PREVIEW_SIZE = 320;
const PREVIEW_INTERVAL = 56;
const STALE_FRAME = 300;
const STEADY_TIME = 720;
const PAGE_REMOVAL_TIME = 360;
const FRAME_MARGIN = 0.015;
const CORNER_TOLERANCE = 0.022;
const FILTERS: { id: Filter; label: string }[] = [
  { id: 'original', label: 'Original' }, { id: 'color', label: 'Auto colour' }, { id: 'gray', label: 'Grayscale' }, { id: 'bw', label: 'Black & white' },
];

export { scanName };
const isPhone = () => document.documentElement.classList.contains('mob');

/** A quarter turn to the right. */
function turnCanvas(src: CanvasImageSource & { width: number; height: number }): HTMLCanvasElement {
  const c = canvasOf(src.height, src.width);
  const g = c.getContext('2d')!;
  g.translate(c.width, 0); g.rotate(Math.PI / 2); g.drawImage(src, 0, 0);
  return c;
}
const thumbOf = (c: HTMLCanvasElement) => {
  const k = Math.min(1, 360 / Math.max(c.width, c.height));
  const t = canvasOf(Math.max(1, Math.round(c.width * k)), Math.max(1, Math.round(c.height * k)));
  t.getContext('2d')!.drawImage(c, 0, 0, t.width, t.height);
  return t.toDataURL('image/jpeg', 0.75);
};

const wait = (ms = 0) => new Promise<void>((r) => setTimeout(r, ms));
const canvasOf = (w: number, h: number) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
const toImg = (c: HTMLCanvasElement): Img => { const d = c.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, c.width, c.height); return { data: d.data, width: d.width, height: d.height }; };
const blobOf = (c: HTMLCanvasElement, type = 'image/jpeg', q = JPEG_Q) => new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('Could not make the picture'))), type, q));

async function fileToCanvas(f: Blob): Promise<HTMLCanvasElement> {
  let src: ImageBitmap | HTMLImageElement;
  try { src = await createImageBitmap(f, { imageOrientation: 'from-image' } as any); }
  catch {
    src = await new Promise<HTMLImageElement>((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('Not a picture')); i.src = URL.createObjectURL(f); });
  }
  const w0 = (src as any).naturalWidth || (src as any).width, h0 = (src as any).naturalHeight || (src as any).height;
  const s = Math.min(1, MAX_SRC / Math.max(w0, h0));
  const c = canvasOf(Math.max(1, Math.round(w0 * s)), Math.max(1, Math.round(h0 * s)));
  c.getContext('2d')!.drawImage(src as CanvasImageSource, 0, 0, c.width, c.height);
  (src as any).close?.();
  return c;
}

export class Scanner {
  root = el('div', 'scn');
  pages: ScanPage[] = [];
  private stream: MediaStream | null = null;
  private video: HTMLVideoElement | null = null;
  private camError = '';
  private previewFrame: number | undefined;
  private waitForPageRemoval = false;
  private queue: File[] = [];
  private screen: 'base' | 'crop' | 'filter' | 'review' | 'busy' = 'base';
  private replaceAt: number | null = null;   // Retake: the new picture takes this page's place
  private name = '';
  private searchable = false;
  private stopSort?: () => void;
  private cur: { src: HTMLCanvasElement; img?: Img; quad: Quad; base?: Img; filter: Filter; fromCamera: boolean; detected: boolean } | null = null;
  private closed = false;

  constructor(private mode: ScanMode, private host: ScanHost) {}

  /** Escape does what the X / Back does; an open question box takes the key first. */
  private onEsc = (e: KeyboardEvent) => { if (e.key === 'Escape' && !document.querySelector('.modal-bg')) { e.preventDefault(); void this.back(); } };

  async open() {
    document.addEventListener('keydown', this.onEsc, true);
    document.body.appendChild(this.root);
    document.body.classList.add('scanning');
    if (this.mode === 'scan') {
      this.root.replaceChildren(el('div', 'scn-wait', {}, 'Starting the camera…'));
      await this.startCamera();
    }
    if (!this.closed) this.showBase();
  }

  /** Photos mode: the picker was opened straight from the tap; its pictures arrive here. */
  async addFiles(files: File[]) {
    this.queue.push(...files.filter((f) => /^image\//.test(f.type) || /\.(jpe?g|png|webp|heic|heif|gif|bmp)$/i.test(f.name)));
    if (this.screen === 'base' && this.queue.length) await this.nextFromQueue();
  }

  // ---------- camera ----------
  private async startCamera() {
    this.camError = '';
    if (!navigator.mediaDevices?.getUserMedia) { this.camError = 'This device has no camera we can use here.'; return; }
    try {
      let stream: MediaStream;
      try { stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 3840 }, height: { ideal: 2160 } }, audio: false }); }
      catch (e: any) { if (e?.name === 'OverconstrainedError') stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false }); else throw e; }
      if (this.closed) { stream.getTracks().forEach((t) => t.stop()); return; }
      this.stream = stream;
      const v = document.createElement('video');
      v.autoplay = true; v.muted = true; v.playsInline = true; v.setAttribute('playsinline', '');
      v.srcObject = this.stream;
      this.video = v;
      await v.play().catch(() => {});
    } catch (e: any) {
      this.stopCamera();
      this.camError = e?.name === 'NotAllowedError' || e?.name === 'SecurityError'
        ? 'The camera is blocked. Allow the camera for PdfStudio in your phone settings, or take or choose photos instead.'
        : 'No camera was found. You can take or choose photos instead.';
    }
  }
  private stopCamera() {
    this.stopPreview();
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.video = null;
  }

  private stopPreview() {
    if (this.previewFrame !== undefined) window.cancelAnimationFrame(this.previewFrame);
    this.previewFrame = undefined;
  }

  private startPreview(video: HTMLVideoElement, outline: SVGSVGElement, hint: HTMLElement) {
    const page = outline.querySelector('polygon')!;
    const sample = canvasOf(1, 1);
    const ctx = sample.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;

    let anchor: Quad | null = null;
    let steadySince = 0, clearSince: number | undefined;
    let lastFrameTime = -1, lastSampleAt = -Infinity;
    const reset = () => { anchor = null; clearSince = undefined; };
    const paint = (quad: Quad | null, message: string, progress = 0) => {
      if (quad) page.setAttribute('points', quad.map(p => p.join(',')).join(' '));
      else page.removeAttribute('points');
      outline.classList.toggle('detected', !!quad);
      outline.style.setProperty('--scan-fill', String(0.08 + progress * 0.16));
      if (hint.textContent !== message) hint.textContent = message;
    };

    const trackFrame = (now: number) => {
      this.previewFrame = window.requestAnimationFrame(trackFrame);
      const { videoWidth: w, videoHeight: h, currentTime } = video;
      if (document.hidden || video.paused || video.readyState < 2 || !w || !h || currentTime === lastFrameTime) {
        if (now - lastSampleAt > STALE_FRAME) {
          reset();
          paint(null, 'Show all four corners of the page');
        }
        return;
      }
      if (now - lastSampleAt < PREVIEW_INTERVAL) return;
      if (now - lastSampleAt > STALE_FRAME) reset();
      lastSampleAt = now;
      lastFrameTime = currentTime;

      const scale = Math.min(1, PREVIEW_SIZE / Math.max(w, h));
      const sw = Math.max(1, Math.round(w * scale)), sh = Math.max(1, Math.round(h * scale));
      if (sample.width !== sw || sample.height !== sh) { sample.width = sw; sample.height = sh; reset(); }
      ctx.drawImage(video, 0, 0, sw, sh);
      const detected = detectDocument(ctx.getImageData(0, 0, sw, sh));
      const quad = detected?.every(([x, y]) => x > sw * FRAME_MARGIN && x < sw * (1 - FRAME_MARGIN)
        && y > sh * FRAME_MARGIN && y < sh * (1 - FRAME_MARGIN))
        ? detected.map(([x, y]): Pt => [x / sw, y / sh]) as Quad : null;
      const visible = quad ? quad.map(([x, y]): Pt => [x * w, y * h]) as Quad : null;
      outline.setAttribute('viewBox', `0 0 ${w} ${h}`);

      if (this.waitForPageRemoval) {
        if (quad) clearSince = undefined;
        else clearSince ??= now;
        if (clearSince !== undefined && now - clearSince >= PAGE_REMOVAL_TIME) this.waitForPageRemoval = false;
        else { paint(visible, 'Move the scanned page out of view to scan the next one'); return; }
      }
      if (!quad) {
        reset();
        paint(null, 'Show all four corners of the page');
        return;
      }
      const initial = anchor;
      if (!initial || quad.some(([x, y], i) => Math.hypot(x - initial[i][0], y - initial[i][1]) > CORNER_TOLERANCE)) {
        anchor = quad;
        steadySince = now;
      }
      const progress = Math.min(1, (now - steadySince) / STEADY_TIME);
      paint(visible, 'Page found. Hold still to scan.', progress);
      if (progress === 1) this.shoot(quad);
    };
    this.previewFrame = window.requestAnimationFrame(trackFrame);
  }

  // ---------- base screen: camera view (or the photo buttons when there is no camera) ----------
  private pickPhotos(capture: boolean) {
    const inp = document.createElement('input');
    inp.type = 'file'; inp.accept = 'image/*'; inp.multiple = true;
    if (capture) inp.setAttribute('capture', 'environment');
    const resume = () => { if (this.screen === 'base' && !this.closed) this.showBase(); };
    inp.oncancel = resume;
    inp.onchange = async () => { await this.addFiles([...(inp.files || [])]); resume(); };
    this.stopPreview();
    inp.click();
  }

  private showBase() {
    if (this.closed) return;
    this.stopPreview();
    this.screen = 'base'; this.cur = null;
    this.stopSort?.(); this.stopSort = undefined;
    const r = this.root;
    r.className = 'scn scn-base';
    const top = el('div', 'scn-top');
    const x = el('button', 'scn-btn', { 'aria-label': 'Close' }, icon('close')); x.onclick = () => void this.back();
    const title = el('div', 'scn-title', {}, this.replaceAt !== null ? `Retake page ${this.replaceAt + 1}` : this.mode === 'photos' ? 'Photos to PDF' : 'Scan');
    const photos = el('button', 'scn-btn txt', {}, `${icon('photos')}<span>Photos</span>`); photos.onclick = () => this.pickPhotos(false);
    top.append(x, title, photos);
    const mid = el('div', 'scn-mid');
    const video = this.video;
    const outline = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const hint = el('div', 'scn-hint', { role: 'status' }, 'Show all four corners of the page');
    if (video) {
      mid.classList.add('live');
      outline.setAttribute('class', 'scn-live-outline');
      outline.setAttribute('aria-hidden', 'true');
      outline.append(document.createElementNS(outline.namespaceURI, 'polygon'));
      mid.append(video, outline, hint);
    } else {
      const msg = this.camError || (this.mode === 'photos' ? 'Choose photos of your pages. Each one can be straightened and cleaned up before it goes into the PDF.' : '');
      mid.append(el('div', 'scn-nocam', {}, `${icon('camera')}<p>${esc(msg)}</p>`));
      const b1 = el('button', 'btn primary', {}, 'Take a photo'); b1.onclick = () => this.pickPhotos(true);
      const b2 = el('button', 'btn', {}, 'Choose photos'); b2.onclick = () => this.pickPhotos(false);
      mid.querySelector('.scn-nocam')!.append(b1, b2);
    }
    const strip = el('div', 'scn-strip');
    this.renderStrip(strip);
    const bar = el('div', 'scn-bar cam');
    const cnt = el('div', 'scn-count', {}, this.pages.length ? `<b>${this.pages.length}</b> page${this.pages.length > 1 ? 's' : ''}` : '');
    const shut = el('button', 'scn-shutter', { 'aria-label': 'Take picture' }, '<i></i>');
    if (!this.video) shut.style.visibility = 'hidden';
    shut.onclick = () => this.shoot();
    const done = el('button', 'btn primary scn-done', {}, 'Done');
    done.style.visibility = this.pages.length ? 'visible' : 'hidden';
    done.onclick = () => this.wrapUp();
    bar.append(cnt, shut, done);
    r.replaceChildren(top, mid, strip, bar);
    if (video) {
      void video.play().catch(() => {});
      this.startPreview(video, outline, hint);
    }
  }

  private renderStrip(box: HTMLElement) {
    box.replaceChildren();
    box.classList.toggle('empty', !this.pages.length);
    this.pages.forEach((p, i) => {
      const c = el('div', 'scn-th');
      c.innerHTML = `<img alt="Page ${i + 1}" src="${p.thumb}"><b>${i + 1}</b>`;
      const row = el('div', 'scn-th-btns');
      const l = el('button', '', { 'aria-label': 'Move earlier' }, '‹'), d = el('button', 'del', { 'aria-label': 'Delete page' }, '×'), rr = el('button', '', { 'aria-label': 'Move later' }, '›');
      l.disabled = i === 0; rr.disabled = i === this.pages.length - 1;
      l.onclick = () => this.move(i, -1); rr.onclick = () => this.move(i, 1);
      d.onclick = () => { this.pages = removeItem(this.pages, i); this.replaceAt = null; this.showBase(); };
      row.append(l, d, rr);
      c.append(row);
      // phones: tap the small picture to see every page big, with rotate, retake, delete and drag to re-order
      c.onclick = () => { if (isPhone()) this.showReview(); };
      box.append(c);
    });
  }
  private move(i: number, d: number) {
    const j = i + d;
    if (j < 0 || j >= this.pages.length) return;
    [this.pages[i], this.pages[j]] = [this.pages[j], this.pages[i]];
    this.replaceAt = null;
    this.showBase();
  }

  private shooting = false;
  private shoot(liveQuad?: Quad) {
    if (this.closed || this.screen !== 'base' || this.shooting) return;
    const v = this.video;
    if (!v || v.readyState < 2 || !v.videoWidth || !v.videoHeight) { toast('The camera is not ready yet', true); return; }
    // the video frame, kept as the fallback (and taken first so a moving hand cannot change it)
    const s = Math.min(1, MAX_SRC / Math.max(v.videoWidth, v.videoHeight));
    const frame = canvasOf(Math.round(v.videoWidth * s), Math.round(v.videoHeight * s));
    frame.getContext('2d')!.drawImage(v, 0, 0, frame.width, frame.height);
    this.shooting = true;
    void this.stillPhoto(v.videoWidth / v.videoHeight).then((photo) => {
      this.shooting = false;
      if (this.closed || this.screen !== 'base') return;
      // a still with the same shape as the preview keeps the corners found live; otherwise the video frame is used
      const c = photo || frame;
      const quad = liveQuad?.map(([x, y]): Pt => [x * c.width, y * c.height]) as Quad | undefined;
      void this.beginCrop(c, true, quad);
    });
  }

  /** The camera's full-resolution still (often 12 MP against 2-8 MP for video), when the phone offers one with the
   *  same shape and orientation as the preview. Anything else (no support, slow, other shape) gives null. */
  private async stillPhoto(videoAspect: number): Promise<HTMLCanvasElement | null> {
    const track = this.stream?.getVideoTracks()[0];
    const IC = (window as any).ImageCapture;
    if (!track || typeof IC !== 'function') return null;
    try {
      const cap = new IC(track);
      const blob: Blob | null = await Promise.race([cap.takePhoto(), wait(PHOTO_WAIT).then(() => null)]);
      if (!blob || this.closed) return null;
      const c = await fileToCanvas(blob);
      const a = c.width / c.height;
      if ((a > 1) !== (videoAspect > 1) || Math.abs(a - videoAspect) / videoAspect > 0.03) return null;
      return c.width > Math.round(this.video!.videoWidth * Math.min(1, MAX_SRC / Math.max(this.video!.videoWidth, this.video!.videoHeight))) ? c : null;
    } catch { return null; }
  }

  private async nextFromQueue() {
    const f = this.queue.shift();
    if (!f || this.closed) { this.showBase(); return; }
    this.stopPreview();
    this.screen = 'busy';
    this.root.replaceChildren(el('div', 'scn-wait', {}, 'Opening photo…'));
    try { await this.beginCrop(await fileToCanvas(f), false); }
    catch { toast(`Could not open ${f.name || 'that photo'}`, true); await this.nextFromQueue(); }
  }

  // ---------- crop ----------
  private async beginCrop(src: HTMLCanvasElement, fromCamera: boolean, liveQuad?: Quad) {
    if (this.closed) return;
    this.stopPreview();
    this.screen = 'busy';
    if (liveQuad) {
      this.cur = { src, quad: liveQuad, filter: 'color', fromCamera, detected: true };
    } else {
      this.root.className = 'scn';
      this.root.replaceChildren(el('div', 'scn-wait', {}, 'Looking for the page…'));
      await wait(30);
      if (this.closed) return;
      const img = toImg(src);
      let quad: Quad | null = null;
      try { quad = detectDocument(img); } catch { quad = null; }
      this.cur = { src, img, quad: quad || insetQuad(src.width, src.height, 0.05), filter: 'color', fromCamera, detected: !!quad };
    }
    this.showCrop();
  }

  private showCrop() {
    const cur = this.cur!;
    this.screen = 'crop';
    const r = this.root;
    r.className = 'scn scn-crop';
    const top = el('div', 'scn-top');
    const back = el('button', 'scn-btn txt', {}, `${icon('chevl')}<span>${cur.fromCamera ? 'Retake' : 'Skip'}</span>`);
    back.onclick = () => void this.retake();
    top.append(back, el('div', 'scn-title', {}, 'Adjust the corners'), el('span', 'scn-gap'));
    const stage = el('div', 'scn-stage');
    const box = el('div', 'scn-imgbox');
    const { src } = cur;
    const view = canvasOf(src.width, src.height);
    view.getContext('2d')!.drawImage(src, 0, 0);
    view.className = 'scn-img';
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', 'scn-poly');
    svg.setAttribute('viewBox', `0 0 ${src.width} ${src.height}`);
    svg.setAttribute('preserveAspectRatio', 'none');
    svg.innerHTML = '<path fill="rgba(0,0,0,.55)" fill-rule="evenodd"></path><polygon fill="rgba(77,141,255,.12)" stroke="#4d8dff" stroke-width="3" vector-effect="non-scaling-stroke"></polygon>';
    box.append(view, svg);
    const handles: HTMLElement[] = [];
    const paint = () => {
      const q = cur.quad;
      (svg.querySelector('polygon') as SVGElement).setAttribute('points', q.map((p) => p.join(',')).join(' '));
      (svg.querySelector('path') as SVGElement).setAttribute('d', `M0 0H${src.width}V${src.height}H0Z M${q.map((p) => p.join(' ')).join(' L')}Z`);
      handles.forEach((h, i) => { h.style.left = `${(q[i][0] / src.width) * 100}%`; h.style.top = `${(q[i][1] / src.height) * 100}%`; });
    };
    ['top left', 'top right', 'bottom right', 'bottom left'].forEach((nm, i) => {
      const h = el('div', 'scn-h', { role: 'slider', 'aria-label': `${nm} corner` }, '<i></i>');
      h.dataset.corner = String(i);
      h.onpointerdown = (e) => {
        e.preventDefault();
        h.setPointerCapture(e.pointerId);
        const mv = (ev: PointerEvent) => {
          const b = box.getBoundingClientRect();
          const x = Math.min(src.width, Math.max(0, ((ev.clientX - b.left) / b.width) * src.width));
          const y = Math.min(src.height, Math.max(0, ((ev.clientY - b.top) / b.height) * src.height));
          cur.quad[i] = [x, y] as Pt; paint();
        };
        const up = () => { h.removeEventListener('pointermove', mv); h.removeEventListener('pointerup', up); h.removeEventListener('pointercancel', up); };
        h.addEventListener('pointermove', mv); h.addEventListener('pointerup', up); h.addEventListener('pointercancel', up);
      };
      handles.push(h); box.append(h);
    });
    stage.append(box);
    // fit the picture inside the stage keeping its shape
    const fit = () => {
      const sb = stage.getBoundingClientRect();
      const k = Math.min((sb.width - 44) / src.width, (sb.height - 44) / src.height);
      if (k > 0) { box.style.width = `${src.width * k}px`; box.style.height = `${src.height * k}px`; }
    };
    const bar = el('div', 'scn-bar crop');
    const full = el('button', 'btn', {}, 'Whole photo'); full.onclick = () => { cur.quad = [[0, 0], [src.width, 0], [src.width, src.height], [0, src.height]]; paint(); };
    const auto = el('button', 'btn', {}, 'Auto'); auto.onclick = () => {
      cur.img ??= toImg(src);
      cur.quad = detectDocument(cur.img) || insetQuad(src.width, src.height, 0.05);
      paint();
    };
    const next = el('button', 'btn primary', {}, 'Next'); next.onclick = () => void this.showFilter();
    bar.append(auto, full, next);
    r.replaceChildren(top, stage, bar);
    fit(); paint();
    requestAnimationFrame(() => { fit(); paint(); });
  }

  // ---------- filter ----------
  private async showFilter() {
    const cur = this.cur!;
    this.screen = 'filter';
    const r = this.root;
    r.className = 'scn scn-filter';
    r.replaceChildren(el('div', 'scn-wait', {}, 'Straightening the page…'));
    await wait(30);
    let sz: { w: number; h: number };
    try {
      sz = outputSize(cur.quad, MAX_OUT);
      cur.base = warpPerspective(cur.img || toImg(cur.src), cur.quad, sz.w, sz.h);
    } catch { toast('Those corners do not make a page. Move them apart.', true); this.showCrop(); return; }
    const top = el('div', 'scn-top');
    const back = el('button', 'scn-btn txt', {}, `${icon('chevl')}<span>Crop</span>`); back.onclick = () => this.showCrop();
    const turn = el('button', 'scn-btn', { type: 'button', 'aria-label': 'Rotate', 'data-act': 'rotate' }, icon('rotr'));
    turn.onclick = async () => {
      const c = turnCanvas(canvasFromImage(cur.base!));
      cur.base = toImg(c);
      out.width = c.width; out.height = c.height;
      await draw();
    };
    top.append(back, el('div', 'scn-title', {}, 'Choose a look'), turn);
    const stage = el('div', 'scn-stage');
    const out = canvasOf(sz.w, sz.h); out.className = 'scn-out';
    stage.append(out);
    const draw = async () => {
      await wait(0);
      const f = applyFilter(cur.base!, cur.filter);
      out.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(f.data), f.width, f.height), 0, 0);
    };
    const chips = el('div', 'scn-chips');
    for (const f of FILTERS) {
      const b = el('button', 'chip' + (f.id === cur.filter ? ' on' : ''), { 'data-filter': f.id }, f.label);
      b.onclick = async () => { cur.filter = f.id; chips.querySelectorAll('.chip').forEach((c) => c.classList.toggle('on', c === b)); await draw(); };
      chips.append(b);
    }
    const bar = el('div', 'scn-bar filt');
    const retake = el('button', 'btn', {}, cur.fromCamera ? 'Retake' : 'Skip'); retake.onclick = () => void this.retake();
    const add = el('button', 'btn', { 'data-act': 'add' }, this.replaceAt !== null ? 'Keep and scan more' : 'Add page'); add.onclick = async () => { if (await this.commit()) await this.afterAdd(); };
    const done = el('button', 'btn primary', { 'data-act': 'done' }, 'Done'); done.onclick = async () => { if (await this.commit()) this.wrapUp(); };
    bar.append(retake, add, done);
    if (typeof window.api?.scanAi === 'function') {
      const ai = el('button', 'btn', { type: 'button' }, 'Suggest cleanup with AI PC');
      ai.onclick = async () => {
        ai.disabled = true;
        const image = canvasFromImage(cur.base!);
        try {
          const result = await suggestScanCleanup(image);
          if (result?.filter && ai.isConnected && this.cur === cur && this.screen === 'filter') {
            const chip = chips.querySelector<HTMLButtonElement>('[data-filter="' + result.filter + '"]');
            chip?.click();
            toast('Review the suggested filter before adding the page.');
          }
        } catch (e) { if (ai.isConnected) toast((e as Error).message, true); }
        finally { image.width = image.height = 1; ai.disabled = false; }
      };
      chips.append(ai);
    }
    r.replaceChildren(top, stage, chips, bar);
    await draw();
  }

  private async commit(): Promise<boolean> {
    const cur = this.cur;
    if (!cur?.base || this.screen !== 'filter') return false;
    this.screen = 'busy';
    try {
      const f = applyFilter(cur.base, cur.filter);
      const c = canvasOf(f.width, f.height);
      c.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(f.data), f.width, f.height), 0, 0);
      const blob = await blobOf(c, pageType(cur.filter));
      const page = { blob, w: f.width, h: f.height, thumb: thumbOf(c) };
      if (this.replaceAt !== null && this.replaceAt < this.pages.length) this.pages = insertItem(removeItem(this.pages, this.replaceAt), page, this.replaceAt);
      else this.pages = insertItem(this.pages, page);
      this.replaceAt = null;
      if (cur.fromCamera && cur.detected) this.waitForPageRemoval = true;
      return true;
    } catch (e: any) {
      this.screen = 'filter';
      toast(`Could not add the page: ${e?.message || e}`, true);
      return false;
    }
  }
  private async afterAdd() {
    this.cur = null;
    if (this.queue.length) await this.nextFromQueue(); else this.showBase();
  }
  private async retake() {
    this.cur = null;
    if (this.queue.length) await this.nextFromQueue(); else this.showBase();
  }

  // ---------- review (phones): every page, drag to re-order, rotate, retake, delete, then Save PDF ----------
  /** "Done": phones look the pages over first; the desktop makes the PDF straight away, as before. */
  private wrapUp() {
    if (isPhone() && this.pages.length) this.showReview(); else void this.finish();
  }

  private showReview() {
    if (this.closed) return;
    this.stopPreview();
    this.stopSort?.();
    this.screen = 'review'; this.cur = null; this.replaceAt = null;
    this.name ||= scanName(this.mode === 'photos' ? 'Photos' : 'Scan').replace(/\.pdf$/i, '');
    const r = this.root;
    const old = r.querySelector('.scn-grid')?.scrollTop || 0;
    r.className = 'scn scn-review';
    const top = el('div', 'scn-top');
    const back = el('button', 'scn-btn txt', { type: 'button' }, `${icon('chevl')}<span>Camera</span>`); back.onclick = () => this.showBase();
    top.append(back, el('div', 'scn-title', {}, `${this.pages.length} page${this.pages.length === 1 ? '' : 's'}`), el('span', 'scn-gap'));
    const grid = el('div', 'scn-grid');
    this.pages.forEach((p, i) => {
      const card = el('div', 'scn-card', { 'data-i': String(i) });
      card.append(el('div', 'scn-pic', {}, `<img alt="Page ${i + 1}" src="${p.thumb}" draggable="false"><b>${i + 1}</b>`));
      const row = el('div', 'scn-card-btns');
      const rot = el('button', '', { type: 'button', 'aria-label': `Rotate page ${i + 1}`, 'data-act': 'rotate' }, icon('rotr'));
      const again = el('button', '', { type: 'button', 'aria-label': `Retake page ${i + 1}`, 'data-act': 'retake' }, icon('camera'));
      const del = el('button', '', { type: 'button', 'aria-label': `Delete page ${i + 1}`, 'data-act': 'delete' }, icon('trash'));
      rot.onclick = () => void this.turnPage(i);
      again.onclick = () => { this.replaceAt = i; this.showBase(); if (!this.video) this.pickPhotos(true); };
      del.onclick = () => { this.pages = removeItem(this.pages, i); if (this.pages.length) this.showReview(); else this.showBase(); };
      row.append(rot, again, del);
      card.append(row);
      grid.append(card);
    });
    const more = el('button', 'scn-addcard', { type: 'button', 'data-act': 'more' }, `${icon('plus')}<span>Add page</span>`);
    more.onclick = () => this.showBase();
    grid.append(more);
    const foot = el('div', 'scn-save');
    const name = el('input', '', { type: 'text', id: 'scnName', 'aria-label': 'Name of the PDF', value: this.name, spellcheck: 'false' });
    name.oninput = () => { this.name = name.value; };
    const ocr = el('label', 'scn-ocr', {}, '<span><b>Make text searchable</b><small>Reads English on this phone</small></span><input type="checkbox" id="scnOcr">');
    const box = ocr.querySelector('input')!;
    box.checked = this.searchable;
    box.onchange = () => { this.searchable = box.checked; };
    const save = el('button', 'btn primary', { type: 'button', 'data-act': 'save' }, 'Save PDF');
    save.onclick = () => void this.finish();
    foot.append(el('p', 'scn-tip', {}, this.pages.length > 1 ? 'Press and hold a page, then drag it to change the order.' : 'Add more pages, or save.'), name, ocr, save);
    r.replaceChildren(top, grid, foot);
    grid.scrollTop = old;
    this.stopSort = enableDragSort({
      container: grid, scroller: grid, itemSel: '.scn-card', grid: true,
      dragSet: (i) => [i],
      onDrop: (from, to) => this.reorderPages(from, to),
    });
  }

  reorderPages(from: number[], to: number) {
    this.pages = moveItems(this.pages, from, to);
    if (this.screen === 'review') this.showReview();
  }

  private async turnPage(i: number) {
    const p = this.pages[i];
    if (!p || this.screen !== 'review') return;
    this.screen = 'busy';
    try {
      const c = turnCanvas(await fileToCanvas(p.blob));
      const blob = await blobOf(c, p.blob.type || 'image/jpeg');
      this.pages[i] = { blob, w: c.width, h: c.height, thumb: thumbOf(c) };
    } catch { toast('Could not rotate that page', true); }
    this.showReview();
  }

  // ---------- finish ----------
  async finish() {
    if (!this.pages.length) { toast('Scan a page first', true); return; }
    this.stopPreview();
    this.screen = 'busy';
    this.root.replaceChildren(el('div', 'scn-wait', {}, 'Making your PDF…'));
    await wait(30);
    try {
      const bytes = await buildPdfFromPages(this.pages);
      const name = pdfName(this.name) || scanName(this.mode === 'photos' ? 'Photos' : 'Scan');
      this.close();
      await this.host.finish(bytes, name, { searchable: this.searchable });
    } catch (e: any) {
      toast(`Could not make the PDF: ${e?.message || e}`, true);
      if (!this.closed) this.wrapUpFailed();
    }
  }

  private wrapUpFailed() { if (isPhone()) this.showReview(); else this.showBase(); }

  /** Android back button / close X. Returns true (it always handles the press while the scanner is up). */
  async back(): Promise<boolean> {
    if (this.screen === 'filter') { this.showCrop(); return true; }
    if (this.screen === 'crop') { await this.retake(); return true; }
    if (this.screen === 'review') { this.showBase(); return true; }
    if (this.screen === 'busy') return true;
    if (this.pages.length || this.queue.length) {
      this.stopPreview();
      this.screen = 'busy';
      const r = await modal('Discard this scan?', `You have ${this.pages.length} scanned page${this.pages.length === 1 ? '' : 's'} that are not saved yet.`, [
        { label: 'Keep scanning', value: 'cancel' }, { label: 'Discard', kind: 'danger', value: 'discard' }]);
      if (r !== 'discard') { this.showBase(); return true; }
    }
    this.close();
    return true;
  }

  close() {
    this.closed = true;
    document.removeEventListener('keydown', this.onEsc, true);
    this.stopSort?.();
    this.stopCamera();
    this.root.remove();
    document.body.classList.remove('scanning');
    if (active === this) active = null;
  }
}

/** pdf-lib: one JPEG per page. Pages shaped like Letter get a Letter sheet (picture fitted inside); anything else gets a page of its own shape. */
export async function buildPdfFromPages(pages: { blob: Blob; w: number; h: number }[]): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const LW = 612, LH = 792;
  for (const p of pages) {
    const bytes = new Uint8Array(await p.blob.arrayBuffer());
    const img = bytes[0] === 0x89 && bytes[1] === 0x50 ? await doc.embedPng(bytes) : await doc.embedJpg(bytes);
    const aspect = p.w / p.h;
    const portrait = aspect <= 1;
    const letter = portrait ? LW / LH : LH / LW;
    let pw: number, ph: number;
    if (Math.abs(aspect - letter) / letter <= 0.12) { pw = portrait ? LW : LH; ph = portrait ? LH : LW; }
    else if (portrait) { pw = Math.round(LH * aspect); ph = LH; }
    else { pw = LH; ph = Math.round(LH / aspect); }
    const page = doc.addPage([pw, ph]);
    const k = Math.min(pw / p.w, ph / p.h);
    const w = p.w * k, h = p.h * k;
    page.drawImage(img, { x: (pw - w) / 2, y: (ph - h) / 2, width: w, height: h });
  }
  return doc.save();
}

let active: Scanner | null = null;
export const scannerOpen = () => !!active;
export function scannerBack(): Promise<boolean> { return active ? active.back() : Promise.resolve(false); }

/** Open the scanner. 'photos' pops the photo picker right away (it must run inside the tap that called us). */
export function openScanner(mode: ScanMode, host: ScanHost): Scanner {
  if (active) return active;
  const s = new Scanner(mode, host);
  active = s;
  if (mode === 'photos') {
    const inp = document.createElement('input');
    inp.type = 'file'; inp.accept = 'image/*'; inp.multiple = true;
    inp.onchange = () => { const f = [...(inp.files || [])]; if (f.length) void s.addFiles(f); };
    inp.click();
  }
  void s.open();
  return s;
}
