import { createWorker, type Worker } from 'tesseract.js';
import {
  beginMarkedContent, beginText, endMarkedContent, endText, PDFDocument, popGraphicsState, pushGraphicsState, setFontAndSize, setTextMatrix,
  setTextRenderingMode, showText, StandardFonts, TextRenderingMode,
} from 'pdf-lib';
import { pdfjsLib, type DocTab } from './doc';
import { renderPageCanvas } from './pagecanvas';

export async function recognizePages(tab: DocTab, indices: number[], status: (label: string) => void) {
  const doc = await PDFDocument.load(tab.bytes);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const encodable = new Set(font.getCharacterSet());
  const assets = new URL('./ocr/', location.href);
  let worker: Worker | undefined;
  let pages = 0, skipped = 0;
  let rejectEngine!: (cause: Error) => void;
  const engineError = new Promise<never>((_, reject) => { rejectEngine = reject; });
  const wait = async <T>(op: Promise<T>): Promise<T> => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([op, engineError, new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('Text recognition did not respond. Try one page at a time.')), 90_000);
      })]);
    } finally { clearTimeout(timer); }
  };
  try {
    for (const index of indices) {
      const view = await tab.getPage(index);
      const existing = await view.getTextContent();
      if (existing.items.some(item => 'str' in item && item.str.trim())) { skipped++; continue; }
      if (!worker) {
        status('Loading English text recognition…');
        const start = createWorker('eng', 1, {
          workerPath: new URL('worker.min.js', assets).href,
          workerBlobURL: false,
          corePath: assets.href,
          langPath: assets.href.replace(/\/$/, ''),
          errorHandler: error => rejectEngine(new Error(String(error))),
        });
        try { worker = await wait(start); }
        catch (error) { void start.then(w => w.terminate(), () => {}); throw error; }
      }
      status('Recognizing text on page ' + (index + 1) + '…');
      const { canvas, viewport } = await renderPageCanvas(view, 240 / 72, 4_000_000, pdfjsLib.AnnotationMode.DISABLE);
      const page = doc.getPage(index);
      const operators: ReturnType<typeof showText>[] = [];
      try {
        const { data } = await wait(worker.recognize(canvas, {}, { blocks: true, text: false }));
        for (const block of data.blocks ?? []) for (const paragraph of block.paragraphs) for (const line of paragraph.lines) {
          for (const word of line.words) {
            const input = word.text.trim().normalize('NFKC');
            const text = [...input].map(ch => encodable.has(ch.codePointAt(0)!) ? ch : '\u00b7').join('');
            const { x0, x1, y0, y1 } = word.bbox;
            if (!text || x1 <= x0 || y1 <= y0) continue;
            const baseline = y1 - (y1 - y0) * 0.1;
            const [u, v] = viewport.convertToPdfPoint(x0, baseline);
            const [right, up] = viewport.convertToPdfPoint(x1, baseline);
            const [topX, topY] = viewport.convertToPdfPoint(x0, baseline - (y1 - y0));
            // A word's text matrix follows the scanned box, including page rotation and crop.
            const advance = font.widthOfTextAtSize(text, 1);
            if (advance <= 0) continue;
            operators.push(setTextMatrix((right-u)/advance, (up-v)/advance, topX-u, topY-v, u, v), showText(font.encodeText(text)));
          }
        }
      } finally { canvas.width = canvas.height = 1; }
      if (operators.length) {
        const resource = page.node.newFontDictionary('OCR', font.ref);
        page.pushOperators(
          beginMarkedContent('PdfStudioOCR'), pushGraphicsState(), beginText(), setFontAndSize(resource, 1),
          setTextRenderingMode(TextRenderingMode.Invisible), ...operators, endText(), popGraphicsState(), endMarkedContent(),
        );
        pages++;
      }
    }
    return { bytes: pages ? await doc.save() : null, pages, skipped };
  } finally { await worker?.terminate(); }
}
