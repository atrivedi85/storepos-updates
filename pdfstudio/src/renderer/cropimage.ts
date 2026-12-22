// Crop a picture (owner, Dec 11 2026): a dialog that shows the picture with a box the person drags to keep one part of it.
// Used for pictures the person added (Add image, Paste image, signatures) and, through "Edit images", for pictures already in the PDF.
import type { Asset } from './types';
import { el, modal } from './util';

/** the part to keep, as fractions of the picture (0..1), measured from its top-left corner */
export interface CropRect { x: number; y: number; w: number; h: number }

const MIN = 0.02;   // the box never gets smaller than 2% of the picture
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** Shows the picture with a crop box. Resolves with the part to keep, or null when cancelled or nothing was cut off. */
export async function cropDialog(title: string, picture: HTMLImageElement | HTMLCanvasElement, note = ''): Promise<CropRect | null> {
  const wrap = el('div', 'crop-ed');
  const tips = el('div', 'crop-tips', {}, 'Drag the box or its squares over the part you want to keep. Everything outside the box is cut off.' + (note ? ' ' + note : ''));
  const stage = el('div', 'crop-stage');
  const shade = el('div', 'crop-shade');
  const box = el('div', 'crop-box', { role: 'group', 'aria-label': 'Part to keep' });
  for (const h of ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']) { const d = el('div', 'crop-h'); d.dataset.h = h; box.appendChild(d); }
  picture.classList.add('crop-pic');
  if (picture instanceof HTMLImageElement) picture.draggable = false;
  stage.append(picture, shade, box);
  const foot = el('div', 'crop-foot');
  const size = el('span', 'crop-size');
  const whole = el('button', 'btn', { type: 'button' }, 'Whole picture');
  foot.append(size, whole);
  wrap.append(tips, stage, foot);

  const natW = picture instanceof HTMLImageElement ? picture.naturalWidth : picture.width;
  const natH = picture instanceof HTMLImageElement ? picture.naturalHeight : picture.height;
  // show it as large as fits (small pictures are enlarged so the box is easy to drag)
  const maxW = Math.min(600, window.innerWidth * 0.84), maxH = Math.min(520, window.innerHeight * 0.56);
  const k = Math.min(maxW / natW, maxH / natH, Math.max(1, 360 / Math.max(natW, natH)));
  picture.style.width = Math.max(24, Math.round(natW * k)) + 'px'; picture.style.height = Math.max(24, Math.round(natH * k)) + 'px';
  let r: CropRect = { x: 0.1, y: 0.1, w: 0.8, h: 0.8 };
  const draw = () => {
    box.style.left = r.x * 100 + '%'; box.style.top = r.y * 100 + '%';
    box.style.width = r.w * 100 + '%'; box.style.height = r.h * 100 + '%';
    const p = (v: number) => (v * 100).toFixed(3) + '%', x0 = p(r.x), y0 = p(r.y), x1 = p(r.x + r.w), y1 = p(r.y + r.h);
    shade.style.clipPath = `polygon(evenodd, 0 0, 100% 0, 100% 100%, 0 100%, 0 0, ${x0} ${y0}, ${x1} ${y0}, ${x1} ${y1}, ${x0} ${y1}, ${x0} ${y0})`;
    size.textContent = `Keeps ${Math.max(1, Math.round(r.w * natW))} × ${Math.max(1, Math.round(r.h * natH))} of ${natW} × ${natH}`;
  };
  whole.onclick = () => { r = { x: 0, y: 0, w: 1, h: 1 }; draw(); };

  // A quick flick of the box on a touch screen could make Chrome swallow the next tap (the Crop button did nothing). `touch-action: none`
  // alone does not stop that; cancelling the touch move does.
  stage.addEventListener('touchmove', (e) => e.preventDefault(), { passive: false });
  stage.addEventListener('pointerdown', (ev) => {
    if (!ev.isPrimary || ev.button !== 0) return;
    ev.preventDefault();
    const area = stage.getBoundingClientRect();
    const at = (e: PointerEvent) => ({ x: clamp01((e.clientX - area.left) / area.width), y: clamp01((e.clientY - area.top) / area.height) });
    const target = ev.target as HTMLElement;
    const handle = target.classList.contains('crop-h') ? target.dataset.h! : '';
    const inBox = !handle && box.contains(target);
    const start = at(ev), was = { ...r };
    stage.setPointerCapture(ev.pointerId);
    const move = (e: PointerEvent) => {
      if (e.pointerId !== ev.pointerId) return;
      const p = at(e);
      if (inBox) {   // move the whole box
        r = { ...was, x: Math.min(1 - was.w, Math.max(0, was.x + p.x - start.x)), y: Math.min(1 - was.h, Math.max(0, was.y + p.y - start.y)) };
      } else if (handle) {   // pull one side or corner
        let x0 = was.x, y0 = was.y, x1 = was.x + was.w, y1 = was.y + was.h;
        if (handle.includes('w')) x0 = Math.min(p.x, x1 - MIN);
        if (handle.includes('e')) x1 = Math.max(p.x, x0 + MIN);
        if (handle.includes('n')) y0 = Math.min(p.y, y1 - MIN);
        if (handle.includes('s')) y1 = Math.max(p.y, y0 + MIN);
        r = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
      } else {   // draw a new box from where the pointer went down
        const x0 = Math.min(start.x, p.x), y0 = Math.min(start.y, p.y);
        const w = Math.abs(p.x - start.x), h = Math.abs(p.y - start.y);
        if (w < MIN || h < MIN) return;
        r = { x: x0, y: y0, w, h };
      }
      draw();
    };
    const stop = (e: PointerEvent) => {
      if (e.pointerId !== ev.pointerId) return;
      stage.removeEventListener('pointermove', move); stage.removeEventListener('pointerup', stop); stage.removeEventListener('pointercancel', stop);
    };
    stage.addEventListener('pointermove', move); stage.addEventListener('pointerup', stop); stage.addEventListener('pointercancel', stop);
  });

  draw();
  const answer = await modal(title, wrap, [{ label: 'Cancel', value: 'cancel' }, { label: 'Crop', kind: 'primary', value: 'crop' }]);
  if (answer !== 'crop') return null;
  if (r.x < 0.001 && r.y < 0.001 && r.w > 0.999 && r.h > 0.999) return null;   // the whole picture: nothing to cut off
  return r;
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not open the picture'));
    img.src = url;
  });
}

/** Asks for the part to keep and returns a new picture with only that part (the rest of the pixels are gone, not just hidden).
 *  fx..fh say which part of the old picture was kept, so the caller can keep it in the same place on the page. */
export async function cropAsset(asset: Asset): Promise<{ bytes: Uint8Array; mime: Asset['mime']; fx: number; fy: number; fw: number; fh: number } | null> {
  const img = await loadImage(asset.url);
  const W = img.naturalWidth, H = img.naturalHeight;
  if (W < 2 || H < 2) return null;
  const r = await cropDialog('Crop image', img);
  if (!r) return null;
  const x = Math.min(W - 1, Math.round(r.x * W)), y = Math.min(H - 1, Math.round(r.y * H));
  const w = Math.max(1, Math.min(W - x, Math.round(r.w * W))), h = Math.max(1, Math.min(H - y, Math.round(r.h * H)));
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  canvas.getContext('2d')!.drawImage(img, x, y, w, h, 0, 0, w, h);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, asset.mime, 0.95));
  if (!blob) throw new Error('Could not crop the picture');
  return { bytes: new Uint8Array(await blob.arrayBuffer()), mime: asset.mime, fx: x / W, fy: y / H, fw: w / W, fh: h / H };
}
