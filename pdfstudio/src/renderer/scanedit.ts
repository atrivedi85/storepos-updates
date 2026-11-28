// "Edit text" on scanned pages (a page that is only a picture): colour sampling and sizing helpers.
// Pure functions on pixel data so they can be tested without a screen.

export interface Pix { data: ArrayLike<number>; width: number; height: number }

const luma = (r: number, g: number, b: number) => 0.299 * r + 0.587 * g + 0.114 * b;
const median = (a: number[]) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[s.length >> 1] : 0; };
export const rgbStr = (c: [number, number, number]) => `rgb(${c[0]},${c[1]},${c[2]})`;

/**
 * Paper colour around a rectangle (canvas pixel coordinates, x0,y0 inclusive, x1,y1 exclusive).
 * Looks at a thin ring just OUTSIDE the rectangle (inside the edge where the rectangle touches the page border),
 * throws away the darkest 40% (letters that touch the ring), and takes the median of each colour channel.
 * Works for white, grey and yellowish paper.
 */
export function paperColor(img: Pix, x0: number, y0: number, x1: number, y1: number): [number, number, number] {
  const { data, width: W, height: H } = img;
  const ring = Math.max(2, Math.round(Math.min(x1 - x0, y1 - y0) * 0.08));
  const px: [number, number, number, number][] = [];
  const take = (x: number, y: number) => {
    if (x < 0 || y < 0 || x >= W || y >= H) return;
    const i = (y * W + x) * 4;
    px.push([data[i], data[i + 1], data[i + 2], luma(data[i], data[i + 1], data[i + 2])]);
  };
  const step = Math.max(1, Math.floor((x1 - x0 + y1 - y0) / 400));
  const edge = (x: number, y: number, ox: number, oy: number) => {
    // prefer outside; if that is off the page use the inside pixel
    const ox2 = x + ox, oy2 = y + oy;
    if (ox2 >= 0 && oy2 >= 0 && ox2 < W && oy2 < H) take(ox2, oy2); else take(x, y);
  };
  for (let r = 1; r <= ring; r++) {
    for (let x = x0; x < x1; x += step) { edge(x, y0, 0, -r); edge(x, y1 - 1, 0, r); }
    for (let y = y0; y < y1; y += step) { edge(x0, y, -r, 0); edge(x1 - 1, y, r, 0); }
  }
  if (!px.length) return [255, 255, 255];
  px.sort((a, b) => b[3] - a[3]);
  const keep = px.slice(0, Math.max(1, Math.ceil(px.length * 0.6)));
  return [median(keep.map((p) => p[0])), median(keep.map((p) => p[1])), median(keep.map((p) => p[2]))];
}

/** Colour of the writing inside a rectangle: mean of the darkest ~4% of pixels, if they are clearly darker than the paper; otherwise black. */
export function inkColor(img: Pix, x0: number, y0: number, x1: number, y1: number, paper: [number, number, number]): [number, number, number] {
  const { data, width: W, height: H } = img;
  x0 = Math.max(0, x0); y0 = Math.max(0, y0); x1 = Math.min(W, x1); y1 = Math.min(H, y1);
  const arr: [number, number, number, number][] = [];
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    const i = (y * W + x) * 4;
    arr.push([data[i], data[i + 1], data[i + 2], luma(data[i], data[i + 1], data[i + 2])]);
  }
  if (!arr.length) return [0, 0, 0];
  arr.sort((a, b) => a[3] - b[3]);
  const top = arr.slice(0, Math.max(1, Math.floor(arr.length * 0.04)));
  const m = (k: 0 | 1 | 2) => Math.round(top.reduce((s, v) => s + v[k], 0) / top.length);
  const c: [number, number, number] = [m(0), m(1), m(2)];
  return luma(...paper) - luma(...c) > 60 ? c : [0, 0, 0];
}

/** Font size (points) from the height of the rectangle the person dragged: the capital letters fill about 70% of it, and Helvetica capitals are 0.718 of the font size. */
export function fontSizeForBox(h: number): number {
  return Math.round(Math.min(200, Math.max(6, (h * 0.7) / 0.718)) * 2) / 2;
}
