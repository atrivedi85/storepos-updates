// Snip (owner, Dec 11 2026): like the Windows Snipping Tool. Drag a box anywhere on a page (text, pictures, anything) and that part
// becomes a picture: a new one-page PDF, or a copy to paste into another PDF. Only what is inside the box goes into the result
// (it is drawn fresh at about 300 dpi), so nothing outside the box is carried along.
import { PDFDocument } from 'pdf-lib';
import type { App } from './app';
import { pdfjsLib, type DocTab } from './doc';
import { buildPdf } from './pdfops';
import type { Box } from './types';
import { baseName, el, modal, toast } from './util';

const DPI = 300, MAX_PIXELS = 24_000_000;

/** Draws one part of a page (box in page points, measured from the top-left of the page as shown) to a canvas. */
async function renderPart(bytes: Uint8Array, pageIndex: number, box: Box): Promise<HTMLCanvasElement> {
  const base = (d: string) => new URL(`./${d}/`, location.href).href;
  const pdf = await pdfjsLib.getDocument({
    data: bytes.slice(), cMapUrl: base('cmaps'), cMapPacked: true, standardFontDataUrl: base('standard_fonts'), iccUrl: base('iccs'), wasmUrl: base('wasm'),
  } as any).promise;
  try {
    const page = await pdf.getPage(pageIndex + 1);
    const scale = Math.min(DPI / 72, Math.sqrt(MAX_PIXELS / (box.w * box.h)));
    const viewport = page.getViewport({ scale, offsetX: -box.x * scale, offsetY: -box.y * scale });
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(box.w * scale)); canvas.height = Math.max(1, Math.round(box.h * scale));
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvas, canvasContext: ctx, viewport } as any).promise;
    return canvas;
  } finally { void pdf.loadingTask.destroy(); }
}

const toPng = (canvas: HTMLCanvasElement) => new Promise<Uint8Array>((resolve, reject) =>
  canvas.toBlob(async (b) => b ? resolve(new Uint8Array(await b.arrayBuffer())) : reject(new Error('Could not make the picture')), 'image/png'));

export async function snipArea(app: App, tab: DocTab, pageIndex: number, area: Box) {
  const info = app.views.get(tab.id)?.pages[pageIndex]?.info;
  if (!info) return;
  // keep the box on the page
  const x = Math.max(0, area.x), y = Math.max(0, area.y);
  const box = { x, y, w: Math.min(info.w, area.x + area.w) - x, h: Math.min(info.h, area.y + area.h) - y };
  if (box.w < 4 || box.h < 4) return;
  await app.runOp(async () => {
    const canvas = await renderPart((await buildPdf(tab)).bytes, pageIndex, box);   // buildPdf: what the person added (text, signatures...) is in the snip too
    const wrap = el('div', 'snip-ed');
    canvas.className = 'snip-pic';
    wrap.append(el('div', '', {}, 'This is the part you picked. Make it a new PDF, or copy it and use Paste image in any PDF.'), canvas);
    const answer = await modal('Snip', wrap, [
      { label: 'Cancel', value: 'cancel' }, { label: 'Copy as picture', value: 'copy' }, { label: 'Make a PDF', value: 'pdf', kind: 'primary' },
    ]);
    if (answer === 'cancel') return;
    const png = await toPng(canvas);
    if (answer === 'copy') { app.editor.clipPicture(png, box.w, box.h); toast('Copied. Use Paste image (Ctrl+V) on any page.'); return; }
    const doc = await PDFDocument.create();
    const image = await doc.embedPng(png);
    doc.addPage([box.w, box.h]).drawImage(image, { x: 0, y: 0, width: box.w, height: box.h });
    const others = app.tabs.filter((t) => /^Snip( \d+)? of /.test(t.name)).length;
    await app.openBytes(await doc.save(), `Snip${others ? ' ' + (others + 1) : ''} of ${baseName(tab.name).replace(/\.pdf$/i, '')}.pdf`, 'new');
    const made = app.active;
    if (made && made !== tab) made.dirty = true;   // not saved anywhere yet: closing it asks first
    toast('The snip is open as a new PDF. Use Save to keep it.');
  });
}
