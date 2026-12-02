import { PDFDocument } from 'pdf-lib';
import type { App } from './app';
import { pdfjsLib } from './doc';
import { applyFilter, type Img } from './imgproc';
import { renderPageCanvas } from './pagecanvas';
import type { ScanAiResult, ScanAiTask } from '../shared/scan-ai';
import { el, modal, showMenu, toast } from './util';

const FILTER_NAMES = { original: 'Original', color: 'Color', gray: 'Grayscale', bw: 'Black & White' };
const notice = 'PdfStudio sends an image of this page through the website to your AI PC.';

export async function runScanAi(task: ScanAiTask, source: HTMLCanvasElement): Promise<ScanAiResult> {
  const scale = Math.min(1, 1600 / Math.max(source.width, source.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(source.width * scale));
  canvas.height = Math.max(1, Math.round(source.height * scale));
  canvas.getContext('2d')!.drawImage(source, 0, 0, canvas.width, canvas.height);
  const image = canvas.toDataURL('image/jpeg', 0.82).split(',')[1];
  canvas.width = canvas.height = 1;
  return window.api.scanAi(task, image);
}

export function canvasFromImage(image: Img): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = image.width;
  canvas.height = image.height;
  canvas.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(image.data), image.width, image.height), 0, 0);
  return canvas;
}

export async function suggestScanCleanup(source: HTMLCanvasElement) {
  if (await modal('Suggest cleanup', notice + ' The AI PC recommends a filter. You can review it before saving.', [
    { label: 'Cancel', value: 'cancel' }, { label: 'Ask AI PC', value: 'run', kind: 'primary' },
  ]) !== 'run') return null;
  return runScanAi('cleanup', source);
}

export function scanAiMenu(app: App, button: HTMLElement) {
  if (!app.active) return;
  const rect = button.getBoundingClientRect();
  showMenu([
    { label: 'Extract information…', action: () => { void scanPage(app, 'extract'); } },
    { label: 'Preview a cleaned page…', action: () => { void scanPage(app, 'cleanup'); } },
  ], rect.left, rect.bottom + 4);
}

async function scanPage(app: App, task: ScanAiTask) {
  const tab = app.active;
  if (!tab) return;
  await app.runOp(async () => {
    const index = tab.currentPage;
    const page = await tab.getPage(index);
    const ready = await modal(task === 'extract' ? 'Extract information' : 'Preview a cleaned page',
      notice + (task === 'extract' ? ' Review the extracted details against the original.' : ' You can open the cleaned page as a separate PDF.'), [
        { label: 'Cancel', value: 'cancel' }, { label: 'Ask AI PC', value: 'run', kind: 'primary' },
      ]);
    if (ready !== 'run' || app.active !== tab) return;
    await window.api.scanAi();
    const { canvas } = await renderPageCanvas(page, 240 / 72, 4_000_000, pdfjsLib.AnnotationMode.DISABLE);
    toast('The AI PC is reading page ' + (index + 1) + '…');
    try {
      const result = await runScanAi(task, canvas);
      if (app.active !== tab) return;
      if (task === 'extract') await showExtraction(result);
      else await openCleanedCopy(app, canvas, page.getViewport({ scale: 1 }), tab.name, index, result);
    } finally { canvas.width = canvas.height = 1; }
  });
}

async function showExtraction(result: ScanAiResult) {
  const wrap = el('div', 'image-editor');
  const output = el('textarea', '', { readonly: '', rows: '12', 'aria-label': 'Extracted information' });
  output.value = [
    result.title, result.summary,
    ...(result.fields ?? []).map(field => field.label + ': ' + field.value),
    result.review ? 'Check against the scan: ' + result.review : '',
  ].filter(Boolean).join('\n');
  if (!output.value) output.value = 'No readable information was found.';
  const copy = el('button', 'btn', { type: 'button' }, 'Copy information');
  copy.onclick = async () => {
    try { await navigator.clipboard.writeText(output.value); toast('Information copied.'); }
    catch { output.focus(); output.select(); toast('Use your device’s copy command.'); }
  };
  wrap.append(output, copy);
  await modal('Extracted information', wrap, [{ label: 'Done', value: 'close' }]);
}

async function openCleanedCopy(app: App, source: HTMLCanvasElement, size: { width: number; height: number },
  name: string, index: number, result: ScanAiResult) {
  const filter = result.filter ?? 'original';
  const pixels = source.getContext('2d')!.getImageData(0, 0, source.width, source.height);
  const preview = canvasFromImage(applyFilter(pixels, filter));
  const wrap = el('div', 'image-editor');
  const image = el('div', 'embedded-preview');
  image.style.width = '400px';
  image.append(preview);
  const toggle = el('button', 'btn', { type: 'button' }, 'Show original');
  toggle.onclick = () => {
    const original = image.firstChild === preview;
    image.replaceChildren(original ? source : preview);
    toggle.textContent = original ? 'Show cleaned page' : 'Show original';
  };
  const description = el('p');
  description.textContent = 'Suggested look: ' + FILTER_NAMES[filter] + (result.reason ? '. ' + result.reason : '.');
  wrap.append(description, image, toggle);
  try {
    if (await modal('Cleaned page preview', wrap, [
      { label: 'Cancel', value: 'cancel' }, { label: 'Open cleaned PDF copy', value: 'open', kind: 'primary' },
    ]) !== 'open') return;
    const doc = await PDFDocument.create();
    const page = doc.addPage([size.width, size.height]);
    const jpg = await doc.embedJpg(preview.toDataURL('image/jpeg', 0.92));
    page.drawImage(jpg, { x: 0, y: 0, width: size.width, height: size.height });
    await app.openBytes(await doc.save(), name.replace(/\.pdf$/i, '') + ' - cleaned page ' + (index + 1) + '.pdf');
  } finally { preview.width = preview.height = 1; }
}
