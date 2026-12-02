// Shrink file size: makes the pictures inside a PDF smaller (fewer pixels, JPEG). Text and drawings are never touched.
// Only pictures that are safe to change are changed: plain JPEGs and plain 8-bit colour/grey pictures with no see-through
// part, no mask, no palette and no CMYK. Anything else is left exactly as it was. A picture is only replaced if the new one is smaller.
import { PDFDocument, PDFName, PDFNumber, PDFRawStream, PDFArray, PDFDict, PDFBool, decodePDFRawStream } from 'pdf-lib';
import type { PDFObject } from 'pdf-lib';
import { buildPdf } from './pdfops';
import type { DocTab } from './doc';
import { el, esc, toast } from './util';

export type ShrinkLevel = 'light' | 'medium' | 'strong';
export const LEVELS: Record<ShrinkLevel, { maxPx: number; quality: number; label: string; help: string }> = {
  light: { maxPx: 2400, quality: 0.85, label: 'Light', help: 'Best quality, smaller file' },
  medium: { maxPx: 1600, quality: 0.72, label: 'Medium', help: 'Good for e-mail' },
  strong: { maxPx: 1200, quality: 0.6, label: 'Strong', help: 'Smallest file, pictures get softer' },
};
export const MIN_IMAGE_BYTES = 20 * 1024;

export interface ShrinkResult { bytes: Uint8Array; before: number; after: number; images: number; changed: number; skipped: number }

const N = (s: string) => PDFName.of(s);
const asName = (o: PDFObject | undefined) => (o instanceof PDFName ? o.decodeText() : '');

function jpegComponents(b: Uint8Array): number {
  let i = 2;
  while (i + 9 < b.length) {
    if (b[i] !== 0xff) { i++; continue; }
    const m = b[i + 1];
    if (m === 0xff) { i++; continue; }
    if ((m >= 0xc0 && m <= 0xcf) && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return b[i + 9];
    i += 2 + ((b[i + 2] << 8) | b[i + 3]);
  }
  return 0;
}

function canvasJpeg(src: CanvasImageSource, sw: number, sh: number, tw: number, th: number, q: number): Promise<Uint8Array> {
  const c = document.createElement('canvas');
  c.width = tw; c.height = th;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, tw, th);
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src, 0, 0, sw, sh, 0, 0, tw, th);
  return new Promise((res, rej) => c.toBlob(async (b) => {
    c.width = c.height = 0;
    if (!b) return rej(new Error('encode'));
    res(new Uint8Array(await b.arrayBuffer()));
  }, 'image/jpeg', q));
}

/** Shrinks the pictures of this PDF. Returns the new bytes (or the original ones if nothing got smaller). */
export async function shrinkPdf(input: Uint8Array, level: ShrinkLevel, onProgress?: (done: number, total: number) => void): Promise<ShrinkResult> {
  const { maxPx, quality } = LEVELS[level];
  const doc = await PDFDocument.load(input, { ignoreEncryption: true, updateMetadata: false });
  const ctx = doc.context;
  const all = ctx.enumerateIndirectObjects().filter(([, o]) => o instanceof PDFRawStream && asName(o.dict.lookup(N('Subtype'))) === 'Image') as [any, PDFRawStream][];
  let changed = 0, skipped = 0, done = 0;
  for (const [ref, stream] of all) {
    onProgress?.(done++, all.length);
    try {
      if (await shrinkOne(doc, ref, stream, maxPx, quality)) changed++; else skipped++;
    } catch { skipped++; }
    if (done % 4 === 0) await new Promise((r) => setTimeout(r, 0));
  }
  onProgress?.(all.length, all.length);
  if (!changed) return { bytes: input, before: input.length, after: input.length, images: all.length, changed: 0, skipped };
  const out = await doc.save({ useObjectStreams: true });
  if (out.length >= input.length) return { bytes: input, before: input.length, after: input.length, images: all.length, changed: 0, skipped: all.length };
  return { bytes: out, before: input.length, after: out.length, images: all.length, changed, skipped };
}

async function shrinkOne(doc: PDFDocument, ref: any, stream: PDFRawStream, maxPx: number, quality: number): Promise<boolean> {
  const d = stream.dict;
  const raw = stream.getContents();
  if (raw.length < MIN_IMAGE_BYTES) return false;
  if (d.has(N('SMask')) || d.has(N('Mask')) || d.has(N('Decode')) || d.has(N('SMaskInData'))) return false;
  const im = d.lookup(N('ImageMask'));
  if (im instanceof PDFBool && im.asBoolean()) return false;
  const w = (d.lookup(N('Width')) as PDFNumber | undefined)?.asNumber();
  const h = (d.lookup(N('Height')) as PDFNumber | undefined)?.asNumber();
  const bpc = (d.lookup(N('BitsPerComponent')) as PDFNumber | undefined)?.asNumber();
  if (!w || !h || bpc !== 8) return false;

  // exactly one filter
  let f = d.lookup(N('Filter'));
  if (f instanceof PDFArray) { if (f.size() !== 1) return false; f = f.lookup(0); }
  const filter = asName(f);
  if (filter !== 'DCTDecode' && filter !== 'FlateDecode') return false;

  // colour space: DeviceRGB / DeviceGray (JPEG may also be ICC based with 1 or 3 components)
  const cs = d.lookup(N('ColorSpace'));
  let comps = 0;
  let keepCs: PDFObject | null = null;
  const csName = asName(cs);
  if (csName === 'DeviceRGB') comps = 3;
  else if (csName === 'DeviceGray') comps = 1;
  else if (filter === 'DCTDecode' && cs instanceof PDFArray && asName(cs.lookup(0)) === 'ICCBased') {
    const prof = cs.lookup(1);
    const n = prof instanceof PDFRawStream ? (prof.dict.lookup(N('N')) as PDFNumber | undefined)?.asNumber() : 0;
    if (n === 3) { comps = 3; keepCs = d.get(N('ColorSpace')) || cs; }
    else if (n === 1) comps = 1;
  }
  if (!comps) return false;

  let src: CanvasImageSource, sw: number, sh: number;
  if (filter === 'DCTDecode') {
    if (jpegComponents(raw) !== comps) return false;
    const bmp = await createImageBitmap(new Blob([raw as BlobPart], { type: 'image/jpeg' }), { colorSpaceConversion: 'none' } as any);
    src = bmp; sw = bmp.width; sh = bmp.height;
  } else {
    if (d.has(N('DecodeParms')) && d.lookup(N('DecodeParms')) instanceof PDFDict) {
      const pr = (d.lookup(N('DecodeParms')) as PDFDict).lookup(N('Predictor'));
      if (pr instanceof PDFNumber && pr.asNumber() > 1 && pr.asNumber() < 10) return false;   // TIFF predictor: not handled
    }
    const px = decodePDFRawStream(stream).decode();
    if (px.length !== w * h * comps) return false;
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const g = c.getContext('2d')!;
    const data = g.createImageData(w, h);
    for (let i = 0, j = 0; i < w * h; i++) {
      if (comps === 3) { data.data[j++] = px[i * 3]; data.data[j++] = px[i * 3 + 1]; data.data[j++] = px[i * 3 + 2]; }
      else { const v = px[i]; data.data[j++] = v; data.data[j++] = v; data.data[j++] = v; }
      data.data[j++] = 255;
    }
    g.putImageData(data, 0, 0);
    src = c; sw = w; sh = h;
  }
  const scale = Math.min(1, maxPx / Math.max(sw, sh));
  const tw = Math.max(1, Math.round(sw * scale)), th = Math.max(1, Math.round(sh * scale));
  const jpg = await canvasJpeg(src, sw, sh, tw, th, quality);
  if ('close' in src) (src as ImageBitmap).close();
  const resized = tw !== sw || th !== sh;
  const limit = filter === 'FlateDecode' ? 0.7 : resized ? 1 : 0.9;
  if (jpg.length >= raw.length * limit) return false;

  const nd = doc.context.obj({});
  for (const [k, v] of d.entries()) {
    const key = k.decodeText();
    if (['Filter', 'DecodeParms', 'DP', 'Length', 'Width', 'Height', 'ColorSpace', 'BitsPerComponent', 'Intent'].includes(key)) continue;
    nd.set(k, v);
  }
  nd.set(N('Width'), doc.context.obj(tw));
  nd.set(N('Height'), doc.context.obj(th));
  nd.set(N('BitsPerComponent'), doc.context.obj(8));
  nd.set(N('ColorSpace'), keepCs ?? N('DeviceRGB'));
  nd.set(N('Filter'), N('DCTDecode'));
  doc.context.assign(ref, PDFRawStream.of(nd, jpg));
  return true;
}

export const fmtSize = (n: number) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

/** The dialog behind the "Shrink" toolbar button. `replace` puts the new bytes in as the open document (undo works). */
export async function shrinkDialog(tab: DocTab, replace: (bytes: Uint8Array) => Promise<void>): Promise<void> {
  let current: Uint8Array;
  try { current = (await buildPdf(tab)).bytes; } catch (e: any) { toast(`Could not read the document: ${e?.message || e}`, true); return; }
  const bg = el('div', 'modal-bg');
  const m = el('div', 'modal');
  m.id = 'shrinkDialog';
  const body = el('div', 'body');
  body.style.cssText = 'display:flex;flex-direction:column;gap:10px;min-width:340px;max-width:440px';
  const size = el('div', '', {}, `Current size: <b id="shrinkNow">${fmtSize(current.length)}</b>`);
  const choices = (Object.keys(LEVELS) as ShrinkLevel[]).map((k, i) =>
    `<label class="chk" style="align-items:flex-start"><input type="radio" name="shl" value="${k}" ${i === 1 ? 'checked' : ''}> <span><b>${LEVELS[k].label}</b> - ${esc(LEVELS[k].help)}<br><small>Pictures up to ${LEVELS[k].maxPx}px wide</small></span></label>`).join('');
  const opts = el('div', '', {}, choices);
  opts.style.cssText = 'display:flex;flex-direction:column;gap:8px';
  const result = el('div', '', { id: 'shrinkResult', 'aria-live': 'polite' });
  const note = el('small', '', {}, 'Only pictures are made smaller. Text and drawings stay the same. You can undo it.');
  body.append(size, opts, result, note);
  const foot = el('div', 'footer');
  const close = el('button', 'btn', { id: 'shrinkClose' }, 'Close');
  const go = el('button', 'btn primary', { id: 'shrinkGo' }, 'Shrink');
  foot.append(close, go);
  m.append(el('h2', '', {}, 'Shrink file size'), body, foot);
  bg.appendChild(m);
  document.getElementById('modal-root')!.appendChild(bg);
  const shut = () => { bg.remove(); document.removeEventListener('keydown', onKey, true); };
  const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); shut(); } };
  document.addEventListener('keydown', onKey, true);
  close.onclick = shut;
  let busy = false;
  go.onclick = async () => {
    if (busy) return;
    busy = true; go.disabled = true;
    const level = (m.querySelector('input[name=shl]:checked') as HTMLInputElement).value as ShrinkLevel;
    result.textContent = 'Working...';
    try {
      const r = await shrinkPdf(current, level, (d, t) => { result.textContent = `Working... picture ${Math.min(d + 1, t)} of ${t}`; });
      if (!r.changed) {
        result.innerHTML = '<b>Nothing to shrink.</b> The pictures are already small, or this file has no pictures that can be changed safely.';
      } else {
        await replace(r.bytes);
        const pct = Math.round((1 - r.after / r.before) * 100);
        result.innerHTML = `New size: <b id="shrinkNew">${fmtSize(r.after)}</b> - saved <b id="shrinkPct">${pct}%</b> (${r.changed} of ${r.images} pictures made smaller). Remember to Save.`;
        (m.querySelector('#shrinkNow') as HTMLElement).textContent = fmtSize(r.after);
        current = r.bytes;
      }
    } catch (e: any) {
      result.textContent = `Could not shrink: ${e?.message || e}`;
    }
    busy = false; go.disabled = false;
  };
}
