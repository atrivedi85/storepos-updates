// Builds the little web page that is printed: one picture per PDF page, each on its own sheet of paper, no margins.
// Used by the web editor (hidden iframe) and by the Windows app (hidden window), so both print the same way.
export interface PrintPage { src: string; wPt: number; hPt: number }

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

export function buildPrintHtml(pages: PrintPage[], title = 'PdfStudio'): string {
  const named = pages.map((p, i) => `@page p${i} { size: ${p.wPt.toFixed(2)}pt ${p.hPt.toFixed(2)}pt; margin: 0 }`).join('\n');
  const sheets = pages.map((p, i) =>
    `<div class="sheet" style="page:p${i};width:${p.wPt.toFixed(2)}pt;height:${p.hPt.toFixed(2)}pt"><img alt="" src="${esc(p.src)}"></div>`).join('\n');
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>
@page { margin: 0 }
${named}
html, body { margin: 0; padding: 0; background: #fff }
.sheet { position: relative; overflow: hidden; page-break-after: always; break-after: page }
.sheet:last-child { page-break-after: auto; break-after: auto }
.sheet img { display: block; width: 100%; height: 100% }
</style></head><body>
${sheets}
</body></html>`;
}
