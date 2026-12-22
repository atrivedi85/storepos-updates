import { PDFDocument } from 'pdf-lib';
import type { App } from './app';
import { pdfjsLib, type DocTab } from './doc';
import { changeEmbeddedImage, cropCorners, embeddedImages } from './embedded-images';
import { cropDialog } from './cropimage';
import { renderPageCanvas } from './pagecanvas';
import { el, modal, toast } from './util';

async function loadEditedBytes(app: App, tab: DocTab, before: Uint8Array, after: Uint8Array) {
  if (app.active !== tab || tab.bytes !== before) return false;
  tab.push();
  await tab.load(after);
  await app.rebuildView(tab);
  return true;
}

export async function editEmbeddedImage(app: App) {
  const tab = app.active;
  if (!tab) return;
  await app.runOp(async () => {
    const before = tab.bytes, index = tab.currentPage;
    const view = await tab.getPage(index);
    const doc = await PDFDocument.load(before);
    const page = doc.getPage(index);
    const { source, placements, ocrLayers } = embeddedImages(page, view);
    if (!placements.length) { toast('No editable embedded images on this page.'); return; }
    const { canvas } = await renderPageCanvas(view, 1, 280_000, pdfjsLib.AnnotationMode.DISABLE);
    if (app.active !== tab || tab.bytes !== before) return;
    const wrap = el('div', 'image-editor');
    const select = el('select', '', { 'aria-label': 'Embedded image' });
    const preview = el('div', 'embedded-preview');
    const boxes = el('div', 'embedded-boxes');
    const dims = view.getViewport({ scale: 1 });
    preview.style.width = Math.min(canvas.width, 430) + 'px';
    preview.append(canvas, boxes);
    const details = el('div', 'embedded-fields');
    const field = (label: string, id: string) => {
      const row = el('label', '', {}, label);
      const input = el('input', '', { id, type: 'number', step: '0.1' });
      row.append(input);
      details.append(row);
      return input;
    };
    const x = field('Left (pt)', 'embedded-x');
    const y = field('Top (pt)', 'embedded-y');
    const width = field('Width (pt)', 'embedded-width');
    const markers = placements.map((image, i) => {
      const number = String(i + 1);
      select.append(el('option', '', { value: String(i) }, 'Image ' + number + ' · ' + Math.round(image.width) + ' × ' + Math.round(image.height) + ' pt'));
      const marker = el('button', 'embedded-hit', { type: 'button', 'aria-label': 'Select image ' + number }, number);
      const choose = () => { if (Number(select.value) !== i) { select.value = String(i); updateInputs(); } };
      marker.onclick = choose;
      marker.onpointerdown = event => {
        if (!event.isPrimary || event.button !== 0) return;
        choose();
        const start = { x: x.valueAsNumber, y: y.valueAsNumber, clientX: event.clientX, clientY: event.clientY };
        const rect = preview.getBoundingClientRect();
        marker.setPointerCapture(event.pointerId);
        marker.onpointermove = move => {
          if (move.pointerId !== event.pointerId) return;
          x.value = (start.x + (move.clientX - start.clientX) * dims.width / rect.width).toFixed(2);
          y.value = (start.y + (move.clientY - start.clientY) * dims.height / rect.height).toFixed(2);
          drawBoxes();
        };
        marker.onlostpointercapture = () => { marker.onpointermove = null; };
      };
      boxes.append(marker);
      return marker;
    });
    function drawBoxes() {
      const active = Number(select.value);
      placements.forEach((image, i) => {
        const editing = i === active;
        const scale = editing ? width.valueAsNumber / image.width : 1;
        const box = markers[i];
        box.classList.toggle('active', editing);
        box.style.left = ((editing ? x.valueAsNumber : image.x) / dims.width * 100) + '%';
        box.style.top = ((editing ? y.valueAsNumber : image.y) / dims.height * 100) + '%';
        box.style.width = (image.width * scale / dims.width * 100) + '%';
        box.style.height = (image.height * scale / dims.height * 100) + '%';
      });
    }
    function updateInputs() {
      const image = placements[Number(select.value)];
      x.value = String(+image.x.toFixed(2)); y.value = String(+image.y.toFixed(2));
      width.value = String(+image.width.toFixed(2));
      drawBoxes();
    }
    select.onchange = updateInputs;
    for (const input of [x, y, width]) input.oninput = drawBoxes;
    const tips = el('div', '', {}, 'Drag a picture’s outline, enter its position or width, crop it, or remove it from this page.' +
      (ocrLayers.length ? ' Image changes clear recognized text on this page. Run Recognize text again afterward.' : ''));
    wrap.append(tips, select, preview, details);
    updateInputs();
    const action = await modal('Edit embedded images', wrap, [
      { label: 'Cancel', value: 'cancel' }, { label: 'Remove image', value: 'remove', kind: 'danger' },
      { label: 'Crop image…', value: 'crop' }, { label: 'Apply', value: 'apply', kind: 'primary' },
    ]);
    if (action === 'cancel' || app.active !== tab || tab.bytes !== before) return;
    const image = placements[Number(select.value)];
    if (action === 'crop') {
      // Crop (owner, Dec 11 2026): show the picture as it looks on the page; the part outside the box is hidden with a clip (the picture's data stays in the file).
      const x0 = Math.max(0, image.x), y0 = Math.max(0, image.y), x1 = Math.min(dims.width, image.x + image.width), y1 = Math.min(dims.height, image.y + image.height);
      const zoom = Math.min(4, 1400 / Math.max(x1 - x0, y1 - y0));
      const { canvas: sharp, viewport: vp } = await renderPageCanvas(view, zoom, 16_000_000, pdfjsLib.AnnotationMode.DISABLE);
      const k = vp.scale, part = document.createElement('canvas');
      part.width = Math.max(1, Math.round((x1 - x0) * k)); part.height = Math.max(1, Math.round((y1 - y0) * k));
      part.getContext('2d')!.drawImage(sharp, x0 * k, y0 * k, part.width, part.height, 0, 0, part.width, part.height);
      const keep = await cropDialog('Crop image', part, 'The cut-off part is hidden, not erased from the file.');
      if (!keep || app.active !== tab || tab.bytes !== before) return;
      const crop = cropCorners(image, view, { x: x0 + keep.x * (x1 - x0), y: y0 + keep.y * (y1 - y0), w: keep.w * (x1 - x0), h: keep.h * (y1 - y0) });
      changeEmbeddedImage(doc, page, source, image, view, { x: image.x, y: image.y, scale: 1, crop }, ocrLayers);
      if (await loadEditedBytes(app, tab, before, await doc.save())) toast('Image cropped. Undo (Ctrl+Z) brings the whole picture back.');
      return;
    }
    const edit = { x: x.valueAsNumber, y: y.valueAsNumber, scale: width.valueAsNumber / image.width };
    if (action === 'apply') {
      if (![edit.x, edit.y, edit.scale].every(Number.isFinite) || edit.scale < 0.01 || edit.scale > 100
        || edit.x >= dims.width || edit.y >= dims.height || edit.x + image.width * edit.scale <= 0 || edit.y + image.height * edit.scale <= 0) {
        toast('Enter a positive width and keep at least part of the image on the page.', true); return;
      }
      if (Math.abs(edit.x - image.x) < 0.006 && Math.abs(edit.y - image.y) < 0.006 && Math.abs(width.valueAsNumber - image.width) < 0.006) return;
    }
    changeEmbeddedImage(doc, page, source, image, view, action === 'remove' ? null : edit, ocrLayers);
    if (await loadEditedBytes(app, tab, before, await doc.save())) {
      toast(action === 'remove' ? 'Image removed.' : 'Image updated.');
    }
  });
}

/** `pages` given = the caller already asked (the scanner's "Make text searchable"), so no second question. */
export async function readScanText(app: App, pages?: number[]) {
  const tab = app.active;
  if (!tab) return;
  const indices = pages || app.targetPages();
  await app.runOp(async () => {
    const before = tab.bytes;
    const count = indices.length === 1 ? 'page ' + (indices[0] + 1) : indices.length + ' selected pages';
    const action = pages ? 'recognize' : await modal('Recognize scanned text', 'Read English text on ' + count + '. You can select, search and copy the text, and keep it by saving the PDF.', [
      { label: 'Cancel', value: 'cancel' }, { label: 'Recognize text', value: 'recognize', kind: 'primary' },
    ]);
    if (action !== 'recognize' || app.active !== tab || tab.bytes !== before) return;
    const status = el('div', 'ocr-progress', { role: 'status', 'aria-live': 'polite' }, 'Starting text recognition…');
    document.body.append(status);
    try {
      const { recognizePages } = await import('./ocr');
      const result = await recognizePages(tab, indices, label => { status.textContent = label; });
      if (result.bytes) {
        if (await loadEditedBytes(app, tab, before, result.bytes)) {
          app.editor.setTool('select');
          toast('Text is ready to select and copy on ' + result.pages + (result.pages === 1 ? ' page.' : ' pages.'));
        }
      } else {
        toast(result.skipped === indices.length ? 'The selected pages already have selectable text.' : 'No English text was found.');
      }
    } finally { status.remove(); }
  });
}
