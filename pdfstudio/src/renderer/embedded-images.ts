import { PDFArray, PDFDict, PDFDocument, PDFName, PDFPage, PDFRawStream, arrayAsString, decodePDFRawStream } from 'pdf-lib';
import type { PDFPageProxy } from 'pdfjs-dist';

type Matrix = [number, number, number, number, number, number];
type Token = { text: string; start: number; end: number };
type Range = { start: number; end: number };
type Placement = {
  start: number; end: number; name: string; matrix: Matrix;
  x: number; y: number; width: number; height: number;
  /** "Crop" (Dec 11 2026): the four corners of the part that shows, in the picture's own space (0..1, y up). x/y/width/height then describe that part. */
  crop?: Point[];
};
type Point = [number, number];
/** A cropped picture is written as: /PdfStudioCrop BMC q <4 corners> h W n /Name Do Q EMC, so it can be found and edited again. */
const CROP_TAG = '/PdfStudioCrop';
const name = PDFName.of;
const identity = (): Matrix => [1, 0, 0, 1, 0, 0];
const multiply = ([a, b, c, d, e, f]: Matrix, [g, h, i, j, k, l]: Matrix): Matrix =>
  [a*g+c*h, b*g+d*h, a*i+c*j, b*i+d*j, a*k+c*l+e, b*k+d*l+f];

// Content syntax is byte-oriented. Keep operand boundaries so image edits leave strings,
// comments, text and other drawing instructions untouched.
function* tokens(source: string): Generator<Token> {
  const atom = /<<|>>|[()[\]<>%]|\/[^\x00\t\n\f\r ()<>\[\]\/%]*|[^\x00\t\n\f\r ()<>\[\]\/%]+/gy;
  const ignore = /(?:[\x00\t\n\f\r ]+|%[^\r\n]*)*/y;
  let at = 0, depth = 0;
  while (at < source.length) {
    ignore.lastIndex = at;
    at = ignore.exec(source) ? ignore.lastIndex : at;
    if (at === source.length) break;
    const start = at;
    atom.lastIndex = at;
    const text = atom.exec(source)?.[0];
    if (!text) throw new Error('Unsupported PDF drawing syntax.');
    at = atom.lastIndex;
    if (text === '(') {
      let nesting = 1;
      while (at < source.length && nesting) {
        const ch = source[at++];
        if (ch === '\\') at++;
        else if (ch === '(') nesting++;
        else if (ch === ')') nesting--;
      }
      if (nesting) throw new Error('Incomplete PDF string.');
    } else if (text === '<') {
      at = source.indexOf('>', at) + 1;
      if (!at) throw new Error('Incomplete PDF hex string.');
    } else if (text === '[' || text === '<<') depth++;
    else if (text === ']' || text === '>>') depth--;
    if (depth < 0) throw new Error('Unbalanced PDF drawing syntax.');
    if (!depth && text !== ']' && text !== '>>') yield { text, start, end: at };
  }
  if (depth) throw new Error('Incomplete PDF drawing syntax.');
}

export function embeddedImages(page: PDFPage, view: PDFPageProxy) {
  const resources = page.node.Resources();
  const images = resources?.lookupMaybe(name('XObject'), PDFDict);
  if (!images) return { source: '', placements: [] as Placement[], ocrLayers: [] as Range[] };
  const contents = page.node.Contents();
  const streams = contents instanceof PDFArray
    ? Array.from({ length: contents.size() }, (_, i) => contents.lookup(i))
    : contents ? [contents] : [];
  let size = 0;
  const source = streams.map(stream => {
    if (!(stream instanceof PDFRawStream)) throw new Error('Unsupported PDF drawing stream.');
    const bytes = decodePDFRawStream(stream).decode();
    size += bytes.length;
    if (size > 16_000_000) throw new Error('This page has too many drawing instructions to edit images safely.');
    return arrayAsString(bytes);
  }).join('\n');
  const viewport = view.getViewport({ scale: 1 });
  const placements: Placement[] = [];
  let state = { matrix: identity(), clipped: false, special: false };
  const stack: typeof state[] = [];
  let operands: Token[] = [];
  const marked: { optional: boolean; ocrStart?: number; crop?: { start: number; pts: Point[]; placement?: Placement } }[] = [];
  const ocrLayers: Range[] = [];
  for (const token of tokens(source)) {
    const op = token.text;
    if (/^(?:\/|[+.\-\d])/.test(op)) {
      if (operands.length < 8) operands.push(token);
      continue;
    }
    if (op === 'BI') throw new Error('This page uses inline images that PdfStudio cannot edit yet.');
    if (op === 'q') stack.push({ ...state });
    if (op === 'Q') state = stack.pop() ?? { matrix: identity(), clipped: true, special: true };
    const cropping = marked[marked.length - 1]?.crop;
    if ((op === 'W' || op === 'W*') && !(cropping && cropping.pts.length === 4)) state.clipped = true;
    if (cropping && (op === 'm' || op === 'l') && operands.length === 2) cropping.pts.push([Number(operands[0].text), Number(operands[1].text)]);
    if (op === 'gs') {
      const ext = resources?.lookupMaybe(name('ExtGState'), PDFDict);
      const opts = ext?.lookupMaybe(name(operands[0]?.text.slice(1) || ''), PDFDict);
      if (opts?.has(name('SMask'))) state.special = opts.get(name('SMask')) !== name('None');
    }
    if (op === 'BDC' || op === 'BMC') {
      const tag = operands[0];
      marked.push({ optional: tag?.text === '/OC', ocrStart: tag?.text === '/PdfStudioOCR' ? tag.start : undefined, crop: op === 'BMC' && tag?.text === CROP_TAG ? { start: tag.start, pts: [] } : undefined });
    }
    if (op === 'EMC') {
      const open = marked.pop();
      if (open?.ocrStart !== undefined) ocrLayers.push({ start: open.ocrStart, end: token.end });
      if (open?.crop?.placement) { open.crop.placement.start = open.crop.start; open.crop.placement.end = token.end; }
    }
    if (op === 'cm') {
      const values = operands.map(t => Number(t.text));
      if (values.length !== 6 || !values.every(Number.isFinite)) throw new Error('Invalid PDF image transform.');
      state.matrix = multiply(state.matrix, values as Matrix);
    }
    const operand = operands[0];
    if (op === 'Do' && !state.clipped && !state.special && !marked.some(m => m.optional || m.ocrStart !== undefined) && operands.length === 1 && operand.text.startsWith('/')) {
      const key = images.keys().find(k => k.toString() === operand.text.replace(/#[\da-f]{2}/gi, m => m.toUpperCase()));
      const obj = key && images.lookup(key);
      if (obj instanceof PDFRawStream && obj.dict.get(name('Subtype')) === name('Image')
        && !obj.dict.has(name('ImageMask')) && !obj.dict.has(name('OC'))) {
        const [a, b, c, d, e, f] = state.matrix;
        const part = cropping && cropping.pts.length === 4 && cropping.pts.every(p => p.every(Number.isFinite)) ? cropping.pts : undefined;
        const corners = (part || [[0, 0], [1, 0], [0, 1], [1, 1]] as Point[])
          .map(([u, v]) => viewport.convertToViewportPoint(a*u + c*v + e, b*u + d*v + f));
        const xs = corners.map(p => p[0]), ys = corners.map(p => p[1]);
        const x = Math.min(...xs), y = Math.min(...ys);
        const width = Math.max(...xs) - x, height = Math.max(...ys) - y;
        if ([x, y, width, height].every(Number.isFinite) && Math.abs(a*d-b*c) > 1e-8 && width > 1 && height > 1
          && x < viewport.width && y < viewport.height && x + width > 0 && y + height > 0) {
          const placement: Placement = { start: operand.start, end: token.end, name: operand.text, matrix: state.matrix, x, y, width, height, crop: part };
          if (part && cropping) cropping.placement = placement;
          placements.push(placement);
        }
      }
    }
    operands = [];
  }
  if (stack.length || marked.length) throw new Error('Unbalanced PDF graphics state.');
  return { source, placements, ocrLayers };
}

export function changeEmbeddedImage(doc: PDFDocument, page: PDFPage, source: string, image: Placement,
  view: PDFPageProxy, edit: { x: number; y: number; scale: number; crop?: Point[] } | null, ocrLayers: Range[]) {
  let replacement = '';
  if (edit) {
    const viewport = view.getViewport({ scale: 1 });
    const [a, b, c, d, e, f] = image.matrix;
    const determinant = a*d - b*c;
    const [x0, y0] = viewport.convertToPdfPoint(image.x, image.y);
    const [x1, y1] = viewport.convertToPdfPoint(edit.x, edit.y);
    // Scale about the visual top-left and express the requested shift in the image's own coordinates.
    const dx = x1-x0 + (1-edit.scale)*(x0-e), dy = y1-y0 + (1-edit.scale)*(y0-f);
    const offsets = [
      (d*dx-c*dy)/determinant, (a*dy-b*dx)/determinant,
    ];
    const [s, tx, ty] = [edit.scale, ...offsets].map(v => v.toFixed(8));
    const part = edit.crop || image.crop;   // moving or resizing a cropped picture keeps its crop
    const n = (v: number) => String(+v.toFixed(6));
    const draw = part
      ? CROP_TAG + ' BMC q ' + part.map(([u, v], i) => n(u) + ' ' + n(v) + (i ? ' l' : ' m')).join(' ') + ' h W n ' + image.name + ' Do Q EMC'
      : image.name + ' Do';
    replacement = '\nq ' + s + ' 0 0 ' + s + ' ' + tx + ' ' + ty + ' cm ' + draw + ' Q\n';
  }
  const changes = [...ocrLayers.map(range => ({ ...range, text: '' })), { ...image, text: replacement }];
  let changed = source;
  for (const change of changes.sort((a, b) => b.start - a.start)) {
    changed = changed.slice(0, change.start) + '\n' + change.text + '\n' + changed.slice(change.end);
  }
  page.node.set(name('Contents'), doc.context.register(doc.context.flateStream(Uint8Array.from(changed, c => c.charCodeAt(0)))));
}

/** The corners of a rectangle on the page as shown (viewport points, top-left origin), in the picture's own space, for changeEmbeddedImage's crop. */
export function cropCorners(image: Placement, view: PDFPageProxy, box: { x: number; y: number; w: number; h: number }): Point[] {
  const viewport = view.getViewport({ scale: 1 });
  const [a, b, c, d, e, f] = image.matrix, det = a*d - b*c;
  return ([[box.x, box.y], [box.x + box.w, box.y], [box.x + box.w, box.y + box.h], [box.x, box.y + box.h]] as Point[]).map(([X, Y]) => {
    const [px, py] = viewport.convertToPdfPoint(X, Y);
    return [(d*(px-e) - c*(py-f)) / det, (a*(py-f) - b*(px-e)) / det] as Point;
  });
}
