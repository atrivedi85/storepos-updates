#!/usr/bin/env python3
"""TrivediAI Document maker (Dec 19 2026): builds a Word, Excel, PowerPoint or PDF file from a plan (a small JSON file).

    make_doc.py <spec.json> <out file> [--soffice PATH] [--no-soffice]

Run by Trivedi Home (home/agent/trivedi_home.py) with the Ad Maker's private Python (it has python-docx, openpyxl, python-pptx,
reportlab after setup-docs.sh). Next to <out file> it also writes, when it can:
    copy.pdf       a PDF copy of a Word or PowerPoint file (LibreOffice if it is on the Mac, else made from the same plan with reportlab)
    preview.png    the first page as a picture (PDF, Word, PowerPoint)
    preview.html   a small table of the first sheet (Excel), all words escaped, shown only inside a sandboxed frame
The last line printed is a JSON line, {"ok": true, "kind": ..., "pdf": ..., "preview": ..., "previewHtml": ...} or {"ok": false, "error": ...}.

The plan (spec):
  common      {"kind": "docx"|"xlsx"|"pptx"|"pdf", "title": "...", "subtitle": "..."}
  docx, pdf   "blocks": [{"type": "heading", "text": "...", "level": 1|2}, {"type": "paragraph", "text": "..."},
                          {"type": "bullets"|"numbered"|"checklist", "items": ["..."]}, {"type": "table", "headers": [..], "rows": [[..]]}]
  xlsx        "sheets": [{"name": "...", "headers": [..], "rows": [[..]], "formats": ["text","money","number","integer","percent","date"],
                          "totals": {"label": "Total", "columns": ["Qty", "Cost"]}}]   a cell like "=B{r}*C{r}" is a formula ({r} = its row)
  pptx        "slides": [{"title": "...", "bullets": ["..."], "notes": "..."}]   (a dark title slide is added in front)
"""
import sys, os, json, re, html, shutil, subprocess, tempfile, datetime

GOLD, INK, GREY, LIGHT, BAND = 'F2B01E', '1B1B1F', '5A5A63', 'F4F4F6', 'F7F7F9'
FONT = 'Calibri'


class Problem(Exception):
    pass


def txt(v):
    return '' if v is None else str(v).strip()


def clean_name(s, dflt='Document'):
    s = re.sub(r'[^\w \-]+', ' ', txt(s), flags=re.U)
    s = re.sub(r'\s+', ' ', s).strip()
    return (s or dflt)[:60]


# ---------- reading the plan ----------
def blocks_of(spec):
    out = []
    for b in spec.get('blocks') or []:
        if isinstance(b, dict) and b.get('type'):
            out.append(b)
    for s in spec.get('sections') or []:                       # older shape: sections with heading / paragraphs / bullets / table
        if not isinstance(s, dict):
            continue
        if s.get('heading'):
            out.append({'type': 'heading', 'text': s['heading'], 'level': 1})
        for p in s.get('paragraphs') or []:
            out.append({'type': 'paragraph', 'text': p})
        if s.get('bullets'):
            out.append({'type': 'bullets', 'items': s['bullets']})
        if s.get('table'):
            out.append(dict(s['table'], type='table'))
    if not out:
        raise Problem('The plan for the document had nothing in it.')
    return out


def table_of(b):
    heads = [txt(h) for h in (b.get('headers') or [])]
    rows = [[txt(c) for c in (r if isinstance(r, list) else [r])] for r in (b.get('rows') or [])]
    n = max([len(heads)] + [len(r) for r in rows] + [1])
    heads = heads + [''] * (n - len(heads)) if heads else []
    return heads, [r + [''] * (n - len(r)) for r in rows], n


def slides_of(spec):
    out = []
    for s in spec.get('slides') or []:
        if not isinstance(s, dict):
            continue
        b = s.get('bullets') or ([s['text']] if s.get('text') else [])
        out.append({'title': txt(s.get('title')), 'bullets': [txt(x) for x in (b if isinstance(b, list) else [b]) if txt(x)], 'notes': txt(s.get('notes'))})
    if not out:
        raise Problem('The plan for the slides had no slides in it.')
    return out


# ---------- Word ----------
def build_docx(spec, out):
    from docx import Document
    from docx.shared import Pt, RGBColor, Inches
    from docx.enum.text import WD_ALIGN_PARAGRAPH
    from docx.oxml.ns import qn
    from docx.oxml import OxmlElement

    def rgb(h):
        return RGBColor.from_string(h)

    def set_font(style, size, bold=None, color=INK):
        style.font.name = FONT
        style.font.size = Pt(size)
        if bold is not None:
            style.font.bold = bold
        style.font.color.rgb = rgb(color)
        rpr = style.element.get_or_add_rPr()
        rf = rpr.find(qn('w:rFonts'))
        if rf is None:
            rf = OxmlElement('w:rFonts')
            rpr.append(rf)
        for a in ('w:ascii', 'w:hAnsi', 'w:cs', 'w:eastAsia'):
            rf.set(qn(a), FONT)

    def border(par, side, color, size):
        ppr = par._p.get_or_add_pPr()
        bd = OxmlElement('w:pBdr')
        e = OxmlElement('w:' + side)
        for k, v in (('val', 'single'), ('sz', str(size)), ('space', '4'), ('color', color)):
            e.set(qn('w:' + k), v)
        bd.append(e)
        ppr.append(bd)

    def shade(cell, color):
        tcpr = cell._tc.get_or_add_tcPr()
        sh = OxmlElement('w:shd')
        sh.set(qn('w:val'), 'clear'); sh.set(qn('w:color'), 'auto'); sh.set(qn('w:fill'), color)
        tcpr.append(sh)

    d = Document()
    sec = d.sections[0]
    sec.page_width, sec.page_height = Inches(8.5), Inches(11)
    for m in ('left_margin', 'right_margin'):
        setattr(sec, m, Inches(1))
    sec.top_margin = sec.bottom_margin = Inches(0.9)
    set_font(d.styles['Normal'], 11)
    d.styles['Normal'].paragraph_format.space_after = Pt(6)
    d.styles['Normal'].paragraph_format.line_spacing = 1.15
    set_font(d.styles['Heading 1'], 16, True)
    set_font(d.styles['Heading 2'], 13, True, GREY if False else INK)
    for n, (b, a) in (('Heading 1', (16, 6)), ('Heading 2', (10, 4))):
        d.styles[n].paragraph_format.space_before = Pt(b)
        d.styles[n].paragraph_format.space_after = Pt(a)
        d.styles[n].paragraph_format.keep_with_next = True
    for n in ('List Bullet', 'List Number'):
        set_font(d.styles[n], 11)
        d.styles[n].paragraph_format.space_after = Pt(3)

    title = txt(spec.get('title')) or 'Document'
    d.core_properties.title = title
    d.core_properties.author = 'TrivediAI'
    p = d.add_paragraph()
    p.paragraph_format.space_after = Pt(4)
    r = p.add_run(title)
    r.bold = True; r.font.size = Pt(26); r.font.name = FONT; r.font.color.rgb = rgb(INK)
    border(p, 'bottom', GOLD, 18)                                # the one gold accent: a rule under the title
    if txt(spec.get('subtitle')):
        sp = d.add_paragraph()
        sr = sp.add_run(txt(spec['subtitle']))
        sr.font.size = Pt(12); sr.font.color.rgb = rgb(GREY); sr.font.name = FONT
        sp.paragraph_format.space_before = Pt(6)

    for b in blocks_of(spec):
        t = b.get('type')
        if t == 'heading':
            d.add_heading(txt(b.get('text')), level=2 if int(b.get('level') or 1) >= 2 else 1)
        elif t in ('bullets', 'numbered', 'checklist'):
            for it in b.get('items') or []:
                if t == 'checklist':
                    q = d.add_paragraph()
                    q.paragraph_format.left_indent = Inches(0.25)
                    q.paragraph_format.first_line_indent = Inches(-0.25)
                    q.paragraph_format.space_after = Pt(3)
                    box = q.add_run('\u2610  ')
                    box.font.name = 'Segoe UI Symbol'
                    q.add_run(txt(it))
                else:
                    d.add_paragraph(txt(it), style='List Bullet' if t == 'bullets' else 'List Number')
        elif t == 'table':
            heads, rows, n = table_of(b)
            if not n or not (heads or rows):
                continue
            tb = d.add_table(rows=(1 if heads else 0) + len(rows), cols=n)
            tb.style = 'Table Grid'
            tb.autofit = True
            allrows = ([heads] if heads else []) + rows
            for i, row in enumerate(allrows):
                for j, val in enumerate(row):
                    c = tb.cell(i, j)
                    c.text = ''
                    run = c.paragraphs[0].add_run(val)
                    run.font.size = Pt(10); run.font.name = FONT
                    c.paragraphs[0].paragraph_format.space_after = Pt(2)
                    if heads and i == 0:
                        run.bold = True; run.font.color.rgb = rgb('FFFFFF'); shade(c, INK)
                    elif i % 2 == 0:
                        shade(c, BAND)
            d.add_paragraph().paragraph_format.space_after = Pt(2)
        else:
            tx = txt(b.get('text'))
            if tx:
                d.add_paragraph(tx)
    d.save(out)


# ---------- PDF (reportlab) ----------
def pdf_fonts(text):
    """Helvetica, or a Unicode font from the Mac / Linux when the words need one (Gujarati, Hindi ...)."""
    if all(ord(c) < 256 or c in '\u2013\u2014\u2018\u2019\u201c\u201d\u2022\u2026\u20ac' for c in text):
        return 'Helvetica', 'Helvetica-Bold'
    from reportlab.pdfbase import pdfmetrics
    from reportlab.pdfbase.ttfonts import TTFont
    for reg, bold in (('/System/Library/Fonts/Supplemental/Arial Unicode.ttf', None), ('/Library/Fonts/Arial Unicode.ttf', None),
                      ('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf')):
        if os.path.isfile(reg):
            try:
                pdfmetrics.registerFont(TTFont('DocUni', reg))
                pdfmetrics.registerFont(TTFont('DocUni-B', bold if bold and os.path.isfile(bold) else reg))
                return 'DocUni', 'DocUni-B'
            except Exception:
                continue
    return 'Helvetica', 'Helvetica-Bold'


def all_text(spec):
    return json.dumps(spec, ensure_ascii=False)


def build_pdf(spec, out):
    from reportlab.lib.pagesizes import letter, landscape
    from reportlab.lib import colors
    from reportlab.lib.styles import ParagraphStyle
    from reportlab.lib.units import inch
    from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle, HRFlowable, PageBreak, KeepTogether
    from xml.sax.saxutils import escape

    fr, fb = pdf_fonts(all_text(spec))
    ink, grey, gold = colors.HexColor('#' + INK), colors.HexColor('#' + GREY), colors.HexColor('#' + GOLD)
    S = {
        'title': ParagraphStyle('t', fontName=fb, fontSize=26, leading=31, textColor=ink, spaceAfter=6),
        'sub': ParagraphStyle('s', fontName=fr, fontSize=12, leading=16, textColor=grey, spaceBefore=6, spaceAfter=8),
        'h1': ParagraphStyle('h1', fontName=fb, fontSize=16, leading=20, textColor=ink, spaceBefore=14, spaceAfter=6, keepWithNext=1),
        'h2': ParagraphStyle('h2', fontName=fb, fontSize=13, leading=17, textColor=ink, spaceBefore=10, spaceAfter=4, keepWithNext=1),
        'p': ParagraphStyle('p', fontName=fr, fontSize=11, leading=15, textColor=ink, spaceAfter=6),
        'li': ParagraphStyle('li', fontName=fr, fontSize=11, leading=15, textColor=ink, leftIndent=18, bulletIndent=4, spaceAfter=3),
        'cell': ParagraphStyle('c', fontName=fr, fontSize=9.5, leading=12, textColor=ink),
        'head': ParagraphStyle('hd', fontName=fb, fontSize=9.5, leading=12, textColor=colors.white),
    }
    kind = spec.get('kind')
    land = kind == 'pptx'
    ps = landscape(letter) if land else letter

    def footer(c, doc):
        c.saveState(); c.setFont(fr, 8.5); c.setFillColor(grey)
        c.drawRightString(ps[0] - 0.9 * inch, 0.5 * inch, 'Page %d' % doc.page); c.restoreState()

    story = []

    def table_flow(b):
        heads, rows, n = table_of(b)
        if not n or not (heads or rows):
            return None
        data = ([[Paragraph(escape(h), S['head']) for h in heads]] if heads else []) + [[Paragraph(escape(c), S['cell']) for c in r] for r in rows]
        t = Table(data, colWidths=[(ps[0] - 1.8 * inch) / n] * n, repeatRows=1 if heads else 0)
        st = [('GRID', (0, 0), (-1, -1), 0.4, colors.HexColor('#C9C9D1')), ('VALIGN', (0, 0), (-1, -1), 'TOP'),
              ('TOPPADDING', (0, 0), (-1, -1), 4), ('BOTTOMPADDING', (0, 0), (-1, -1), 4)]
        if heads:
            st.append(('BACKGROUND', (0, 0), (-1, 0), ink))
        for i in range(2 if heads else 1, len(data), 2):
            st.append(('BACKGROUND', (0, i), (-1, i), colors.HexColor('#' + BAND)))
        t.setStyle(TableStyle(st))
        return t

    title = txt(spec.get('title')) or 'Document'
    if kind == 'pptx':                                            # a PDF copy of slides: one page per slide
        story += [Spacer(1, 1.6 * inch), Paragraph(escape(title), S['title']), HRFlowable(width=1.2 * inch, thickness=3, color=gold, hAlign='LEFT', spaceBefore=4, spaceAfter=8)]
        if txt(spec.get('subtitle')):
            story.append(Paragraph(escape(txt(spec['subtitle'])), S['sub']))
        for s in slides_of(spec):
            story += [PageBreak(), Paragraph(escape(s['title']), S['title']), HRFlowable(width=0.8 * inch, thickness=3, color=gold, hAlign='LEFT', spaceBefore=2, spaceAfter=10)]
            for x in s['bullets']:
                story.append(Paragraph(escape(x), ParagraphStyle('sl', parent=S['li'], fontSize=16, leading=22, spaceAfter=8), bulletText='\u2022'))
    else:
        story += [Paragraph(escape(title), S['title']), HRFlowable(width='100%', thickness=2, color=gold, spaceBefore=2, spaceAfter=4)]
        if txt(spec.get('subtitle')):
            story.append(Paragraph(escape(txt(spec['subtitle'])), S['sub']))
        for b in blocks_of(spec):
            t = b.get('type')
            if t == 'heading':
                story.append(Paragraph(escape(txt(b.get('text'))), S['h2' if int(b.get('level') or 1) >= 2 else 'h1']))
            elif t in ('bullets', 'numbered', 'checklist'):
                for i, it in enumerate(b.get('items') or [], 1):
                    mark = '\u2022' if t == 'bullets' else ('%d.' % i if t == 'numbered' else '[   ]')
                    story.append(Paragraph(escape(txt(it)), S['li'], bulletText=mark))
            elif t == 'table':
                tf = table_flow(b)
                if tf is not None:
                    story += [tf, Spacer(1, 8)]
            elif txt(b.get('text')):
                story.append(Paragraph(escape(txt(b['text'])), S['p']))
    pdf = SimpleDocTemplate(out, pagesize=ps, leftMargin=0.9 * inch, rightMargin=0.9 * inch, topMargin=0.8 * inch, bottomMargin=0.8 * inch, title=title, author='TrivediAI')

    def first(c, doc):
        if land:                                                  # the dark title page of the slides
            c.saveState(); c.setFillColor(ink); c.rect(0, 0, ps[0], ps[1], stroke=0, fill=1); c.restoreState()
    if land:
        story[1].style = ParagraphStyle('tt', parent=S['title'], textColor=colors.white, fontSize=34, leading=40)
        if txt(spec.get('subtitle')):
            story[3].style = ParagraphStyle('ts', parent=S['sub'], textColor=colors.HexColor('#C8C8D0'))
    pdf.build(story, onFirstPage=first if land else footer, onLaterPages=footer)


# ---------- Excel ----------
FORMATS = {'money': '"$"#,##0.00', 'number': '#,##0.00', 'integer': '#,##0', 'percent': '0.0%', 'date': 'mm/dd/yyyy'}


def col_index(ref, heads):
    """A column named by its header, a 1-based number, or letters -> 0-based index (or None)."""
    from openpyxl.utils import column_index_from_string
    if isinstance(ref, int) or (isinstance(ref, str) and ref.strip().isdigit()):
        i = int(ref) - 1
        return i if 0 <= i < len(heads) else None
    s = txt(ref)
    for i, h in enumerate(heads):
        if h.lower() == s.lower():
            return i
    if re.fullmatch(r'[A-Za-z]{1,2}', s):
        i = column_index_from_string(s.upper()) - 1
        return i if i < len(heads) else None
    return None


def to_cell(v, fmt):
    if isinstance(v, (int, float)) or v is None:
        return v
    s = str(v).strip()
    if s.startswith('='):
        return s
    if fmt in ('money', 'number', 'integer', 'percent'):
        t = re.sub(r'[$,\s]', '', s)
        pct = t.endswith('%')
        t = t.rstrip('%')
        try:
            n = float(t)
            if pct:
                n /= 100
            return int(n) if fmt == 'integer' and n == int(n) else n
        except ValueError:
            return s
    if fmt == 'date':
        for f in ('%Y-%m-%d', '%m/%d/%Y', '%m/%d/%y'):
            try:
                return datetime.datetime.strptime(s, f)
            except ValueError:
                pass
    return s


def sheet_grid(sh):
    """The sheet as plain rows (numbers and words), with the formulas worked out, for the preview."""
    heads = [txt(h) for h in sh.get('headers') or []]
    n = max([len(heads)] + [len(r) for r in sh.get('rows') or [] if isinstance(r, list)] + [1])
    fm = [txt(x).lower() for x in (sh.get('formats') or [])] + [''] * n
    rows = [(r if isinstance(r, list) else [r]) for r in sh.get('rows') or []]
    grid = [list(h for h in heads) + [''] * (n - len(heads))] if heads else []
    off = len(grid)
    for ri, r in enumerate(rows):
        grid.append([to_cell((r + [None] * n)[ci], fm[ci]) if not (isinstance((r + [None] * n)[ci], str) and (r + [None] * n)[ci].startswith('=')) else (r + [None] * n)[ci].replace('{r}', str(ri + 1 + off)) for ci in range(n)])
    tot = sh.get('totals') or {}
    if tot and rows:
        from openpyxl.utils import get_column_letter
        t = [None] * n
        t[0] = txt(tot.get('label')) or 'Total'
        cols = [col_index(c, heads) for c in (tot.get('columns') or [])]
        for ci in cols:
            if ci is not None:
                if ci == 0:
                    t[0] = txt(tot.get('label')) or 'Total'
                else:
                    L = get_column_letter(ci + 1)
                    t[ci] = '=SUM(%s%d:%s%d)' % (L, off + 1, L, off + len(rows))
        grid.append(t)
    return grid, heads, fm[:n], n, off, len(rows)


def calc(grid):
    """Work out =SUM(..) and simple =B2*C2 style formulas for the preview (anything else shows as written)."""
    from openpyxl.utils import column_index_from_string

    def cell(ref, depth=0):
        m = re.fullmatch(r'([A-Z]{1,2})(\d+)', ref)
        c, r = column_index_from_string(m.group(1)) - 1, int(m.group(2)) - 1
        v = grid[r][c] if r < len(grid) and c < len(grid[r]) else None
        if isinstance(v, str) and v.startswith('='):
            return ev(v, depth + 1)
        return v if isinstance(v, (int, float)) else 0

    def ev(f, depth=0):
        if depth > 6:
            return f
        body = f[1:].upper().replace(' ', '')
        try:
            m = re.fullmatch(r'SUM\(([A-Z]{1,2})(\d+):([A-Z]{1,2})(\d+)\)', body)
            if m:
                c1, c2 = column_index_from_string(m.group(1)), column_index_from_string(m.group(3))
                return sum(cell('%s%d' % (chr(64 + c) if c < 27 else m.group(1), r), depth) for c in range(c1, c2 + 1) for r in range(int(m.group(2)), int(m.group(4)) + 1))
            if re.fullmatch(r'[A-Z0-9+\-*/().]+', body):
                expr = re.sub(r'[A-Z]{1,2}\d+', lambda mm: repr(cell(mm.group(0), depth)), body)
                if re.fullmatch(r'[0-9+\-*/(). e]+', expr):
                    return eval(expr, {'__builtins__': {}}, {})        # only digits and + - * / ( ) can be here
        except Exception:
            pass
        return f
    return [[ev(v) if isinstance(v, str) and v.startswith('=') else v for v in r] for r in grid]


def build_xlsx(spec, out):
    from openpyxl import Workbook
    from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
    from openpyxl.utils import get_column_letter

    sheets = [s for s in spec.get('sheets') or [] if isinstance(s, dict)]
    if not sheets:
        raise Problem('The plan for the spreadsheet had no sheets in it.')
    wb = Workbook()
    wb.remove(wb.active)
    used = set()
    head_fill, band = PatternFill('solid', fgColor=INK), PatternFill('solid', fgColor=BAND)
    gold_line = Border(bottom=Side(style='medium', color=GOLD))
    top_line = Border(top=Side(style='thin', color=INK))
    for k, sh in enumerate(sheets):
        name = re.sub(r'[\[\]:*?/\\]', ' ', txt(sh.get('name')) or 'Sheet %d' % (k + 1)).strip()[:31] or 'Sheet %d' % (k + 1)
        while name.lower() in used:
            name = (name[:28] + ' %d' % (k + 1))[:31]
        used.add(name.lower())
        ws = wb.create_sheet(name)
        grid, heads, fm, n, off, nrows = sheet_grid(sh)
        for ri, row in enumerate(grid, 1):
            for ci, v in enumerate(row, 1):
                c = ws.cell(row=ri, column=ci, value=v)
                c.font = Font(name=FONT, size=11)
                fmt = FORMATS.get(fm[ci - 1])
                if fmt and ri > off:
                    c.number_format = fmt
                if heads and ri == 1:
                    c.font = Font(name=FONT, size=11, bold=True, color='FFFFFF')
                    c.fill = head_fill
                    c.border = gold_line
                    c.alignment = Alignment(vertical='center', wrap_text=True)
                elif ri > off and (ri - off) % 2 == 0:
                    c.fill = band
        if sh.get('totals') and nrows:
            for ci in range(1, n + 1):
                c = ws.cell(row=len(grid), column=ci)
                c.font = Font(name=FONT, size=11, bold=True)
                c.border = top_line
        if heads:
            ws.freeze_panes = 'A2'
            ws.row_dimensions[1].height = 22
            if nrows:
                ws.auto_filter.ref = 'A1:%s%d' % (get_column_letter(n), 1 + nrows)
        for ci in range(1, n + 1):
            longest = max([len(txt(r[ci - 1])) if not (isinstance(r[ci - 1], str) and r[ci - 1].startswith('=')) else 12 for r in grid] + [8])
            ws.column_dimensions[get_column_letter(ci)].width = min(48, max(10, longest + 3))
        ws.sheet_view.showGridLines = False
        ws.page_setup.orientation = 'landscape' if n > 6 else 'portrait'
        ws.page_setup.fitToWidth = 1
        ws.page_setup.fitToHeight = 0
        ws.sheet_properties.pageSetUpPr.fitToPage = True
    wb.properties.title = txt(spec.get('title')) or 'Spreadsheet'
    wb.properties.creator = 'TrivediAI'
    wb.save(out)


def xlsx_preview_html(spec, path):
    sh = [s for s in spec.get('sheets') or [] if isinstance(s, dict)][0]
    grid, heads, fm, n, off, nrows = sheet_grid(sh)
    grid = calc(grid)

    def show(v, f):
        if isinstance(v, datetime.datetime):
            return v.strftime('%m/%d/%Y')
        if isinstance(v, float) or isinstance(v, int):
            if f == 'money':
                return '${:,.2f}'.format(v)
            if f == 'percent':
                return '{:.1f}%'.format(v * 100)
            if f == 'integer':
                return '{:,.0f}'.format(v)
            return '{:,.2f}'.format(v).rstrip('0').rstrip('.') if f == 'number' else str(v)
        return txt(v)
    rows = []
    for ri, r in enumerate(grid[:41]):
        tag = 'th' if heads and ri == 0 else 'td'
        rows.append('<tr>' + ''.join('<%s%s>%s</%s>' % (tag, ' class="n"' if isinstance(v, (int, float)) else '', html.escape(show(v, fm[ci])), tag) for ci, v in enumerate(r)) + '</tr>')
    more = '<p class="m">Showing the first 40 rows.</p>' if len(grid) > 41 else ''
    extra = '<p class="m">Sheet: %s%s</p>' % (html.escape(txt(sh.get('name')) or 'Sheet 1'), ' (+%d more sheet%s)' % (len(spec['sheets']) - 1, '' if len(spec['sheets']) == 2 else 's') if len(spec.get('sheets') or []) > 1 else '')
    css = 'body{margin:0;padding:8px;font:13px Calibri,Arial,sans-serif;color:#1b1b1f;background:#fff}table{border-collapse:collapse;width:100%}th{background:#1b1b1f;color:#fff;text-align:left;border-bottom:3px solid #f2b01e}th,td{padding:5px 9px;border:1px solid #dcdce2;white-space:nowrap}tr:nth-child(even) td{background:#f7f7f9}td.n{text-align:right}.m{color:#5a5a63;margin:6px 2px;font-size:12px}'
    with open(path, 'w', encoding='utf-8') as f:
        f.write('<!doctype html><meta charset="utf-8"><style>' + css + '</style>' + extra + '<table>' + ''.join(rows) + '</table>' + more)


# ---------- PowerPoint ----------
def build_pptx(spec, out):
    from pptx import Presentation
    from pptx.util import Inches, Pt, Emu
    from pptx.dml.color import RGBColor
    from pptx.enum.shapes import MSO_SHAPE
    from pptx.enum.text import PP_ALIGN, MSO_ANCHOR
    from pptx.oxml.ns import qn
    from lxml import etree

    def rgb(h):
        return RGBColor.from_string(h)
    prs = Presentation()
    prs.slide_width, prs.slide_height = Inches(13.333), Inches(7.5)
    W, H = prs.slide_width, prs.slide_height
    layout = prs.slide_layouts[5]                                 # "Title Only": the title stays a real title (outline view, reading aloud)

    def style_run(r, size, bold=False, color=INK):
        r.font.name = FONT; r.font.size = Pt(size); r.font.bold = bold; r.font.color.rgb = rgb(color)

    def bar(sl, x, y, w, h):
        s = sl.shapes.add_shape(MSO_SHAPE.RECTANGLE, x, y, w, h)
        s.fill.solid(); s.fill.fore_color.rgb = rgb(GOLD); s.line.fill.background()
        return s

    def title_box(sl, text, x, y, w, h, size, color, anchor=MSO_ANCHOR.TOP):
        t = sl.shapes.title
        t.left, t.top, t.width, t.height = x, y, w, h
        tf = t.text_frame
        tf.word_wrap = True
        tf.vertical_anchor = anchor
        tf.text = ''
        p = tf.paragraphs[0]
        p.alignment = PP_ALIGN.LEFT
        style_run(p.add_run(), size, True, color)
        p.runs[0].text = text
        return t

    title = txt(spec.get('title')) or 'Presentation'
    s0 = prs.slides.add_slide(layout)
    s0.background.fill.solid(); s0.background.fill.fore_color.rgb = rgb(INK)
    title_box(s0, title, Inches(0.9), Inches(2.3), Inches(11.5), Inches(1.9), 44 if len(title) < 45 else 36, 'FFFFFF', MSO_ANCHOR.BOTTOM)
    bar(s0, Inches(0.9), Inches(4.4), Inches(1.4), Emu(45720))
    if txt(spec.get('subtitle')):
        tb = s0.shapes.add_textbox(Inches(0.9), Inches(4.65), Inches(11.5), Inches(1.2))
        tb.text_frame.word_wrap = True
        style_run(tb.text_frame.paragraphs[0].add_run(), 20, False, 'C8C8D0')
        tb.text_frame.paragraphs[0].runs[0].text = txt(spec['subtitle'])
    for i, s in enumerate(slides_of(spec), 1):
        sl = prs.slides.add_slide(layout)
        title_box(sl, s['title'] or ' ', Inches(0.8), Inches(0.5), Inches(11.7), Inches(1.1), 32, INK, MSO_ANCHOR.MIDDLE)
        bar(sl, Inches(0.8), Inches(1.65), Inches(0.9), Emu(36576))
        b = s['bullets']
        if b:
            size = 24 if len(b) <= 4 and max(len(x) for x in b) < 80 else 20 if len(b) <= 6 and max(len(x) for x in b) < 110 else 17
            tb = sl.shapes.add_textbox(Inches(0.8), Inches(2.0), Inches(11.7), Inches(4.8))
            tf = tb.text_frame
            tf.word_wrap = True
            for k, x in enumerate(b):
                p = tf.paragraphs[0] if k == 0 else tf.add_paragraph()
                p.space_after = Pt(10)
                ppr = p._p.get_or_add_pPr()
                ppr.set('marL', '342900'); ppr.set('indent', '-342900')
                bu = etree.SubElement(ppr, qn('a:buChar')); bu.set('char', '\u2022')
                r = p.add_run(); r.text = x
                style_run(r, size, False, INK)
        num = sl.shapes.add_textbox(W - Inches(1.4), H - Inches(0.6), Inches(0.9), Inches(0.4))
        num.text_frame.paragraphs[0].alignment = PP_ALIGN.RIGHT
        rr = num.text_frame.paragraphs[0].add_run(); rr.text = str(i + 1)
        style_run(rr, 12, False, GREY)
        if s['notes']:
            sl.notes_slide.notes_text_frame.text = s['notes']
    prs.core_properties.title = title
    prs.core_properties.author = 'TrivediAI'
    prs.save(out)


# ---------- PDF copy and the first-page picture ----------
def find_soffice(given):
    for c in [given, os.environ.get('SOFFICE'), shutil.which('soffice'), shutil.which('libreoffice'), '/Applications/LibreOffice.app/Contents/MacOS/soffice']:
        if c and os.path.isfile(c) and os.access(c, os.X_OK):
            return c
    return None


def soffice_pdf(soffice, src, dest):
    tmp = tempfile.mkdtemp(prefix='tdoc-')
    try:
        subprocess.run([soffice, '-env:UserInstallation=file://' + os.path.join(tmp, 'profile'), '--headless', '--convert-to', 'pdf', '--outdir', tmp, src],
                       stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=180)
        got = os.path.join(tmp, os.path.splitext(os.path.basename(src))[0] + '.pdf')
        if os.path.isfile(got) and os.path.getsize(got) > 100:
            shutil.move(got, dest)
            return True
    except Exception:
        pass
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
    return False


def pdf_to_png(pdf, png):
    try:
        try:
            import pymupdf as fitz
        except ImportError:
            import fitz
        d = fitz.open(pdf)
        d[0].get_pixmap(matrix=fitz.Matrix(1.4, 1.4)).save(png)
        return os.path.isfile(png)
    except Exception:
        pass
    p = shutil.which('pdftoppm')
    if p:
        try:
            subprocess.run([p, '-png', '-r', '100', '-f', '1', '-l', '1', '-singlefile', pdf, png[:-4]], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=60)
            if os.path.isfile(png):
                return True
        except Exception:
            pass
    p = shutil.which('sips')                                      # every Mac has it; it draws the first page of a PDF
    if p:
        try:
            subprocess.run([p, '-s', 'format', 'png', pdf, '--out', png], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=60)
            return os.path.isfile(png) and os.path.getsize(png) > 0
        except Exception:
            pass
    return False


# ---------- main ----------
def main(argv):
    args = [a for a in argv[1:] if not a.startswith('--')]
    opt = {}
    for i, a in enumerate(argv[1:], 1):
        if a == '--soffice' and i + 1 < len(argv):
            opt['soffice'] = argv[i + 1]
            args = [x for x in args if x != argv[i + 1]]
    if len(args) < 2:
        raise Problem('Usage: make_doc.py <spec.json> <out file>')
    with open(args[0], 'r', encoding='utf-8') as f:
        spec = json.load(f)
    out = args[1]
    kind = txt(spec.get('kind')).lower()
    kind = {'word': 'docx', 'doc': 'docx', 'excel': 'xlsx', 'sheet': 'xlsx', 'powerpoint': 'pptx', 'slides': 'pptx'}.get(kind, kind)
    if kind not in ('docx', 'xlsx', 'pptx', 'pdf'):
        raise Problem('Word, Excel, PowerPoint or PDF: which one should it be?')
    spec['kind'] = kind
    os.makedirs(os.path.dirname(os.path.abspath(out)), exist_ok=True)
    d = os.path.dirname(os.path.abspath(out))
    res = {'ok': True, 'kind': kind, 'title': clean_name(spec.get('title'))}
    {'docx': build_docx, 'xlsx': build_xlsx, 'pptx': build_pptx, 'pdf': build_pdf}[kind](spec, out)
    pdf = out
    if kind in ('docx', 'pptx'):
        pdf = os.path.join(d, 'copy.pdf')
        so = None if '--no-soffice' in argv else find_soffice(opt.get('soffice'))
        if not (so and soffice_pdf(so, out, pdf)):
            build_pdf(spec, pdf)                                  # same plan, made with reportlab
        res['pdf'] = 'copy.pdf'
    if kind == 'xlsx':
        xlsx_preview_html(spec, os.path.join(d, 'preview.html'))
        res['previewHtml'] = 'preview.html'
    elif pdf_to_png(pdf, os.path.join(d, 'preview.png')):
        res['preview'] = 'preview.png'
    return res


if __name__ == '__main__':
    try:
        r = main(sys.argv)
    except Problem as x:
        r = {'ok': False, 'error': str(x)}
    except ImportError as x:
        r = {'ok': False, 'error': 'Documents need a one-time set-up on the Mac (missing: %s).' % (getattr(x, 'name', '') or x)}
    except Exception as x:
        r = {'ok': False, 'error': 'The document could not be built (%s: %s).' % (type(x).__name__, str(x)[:200])}
    print(json.dumps(r))
    sys.exit(0 if r.get('ok') else 1)
