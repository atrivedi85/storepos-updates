import type { PDFPageProxy } from 'pdfjs-dist';

export async function renderPageCanvas(page: PDFPageProxy, maxScale: number, maxPixels: number, annotationMode: number) {
  const base = page.getViewport({ scale: 1 });
  const scale = Math.min(maxScale, Math.sqrt(maxPixels / (base.width * base.height)), 4096 / Math.max(base.width, base.height));
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.ceil(viewport.width));
  canvas.height = Math.max(1, Math.ceil(viewport.height));
  await page.render({ canvas, viewport, annotationMode }).promise;
  return { canvas, viewport };
}
