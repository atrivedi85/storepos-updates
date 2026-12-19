"""Tests for make_doc.py (TrivediAI Document mode). Run: python3 -m unittest home/agent/test_make_doc.py
Runs only where python-docx, openpyxl, python-pptx and reportlab are installed (the Ad Maker's Python on the Mac after setup-docs.sh); skipped otherwise."""
import json, os, subprocess, sys, tempfile, unittest

HERE = os.path.dirname(os.path.abspath(__file__))
try:
    import docx, openpyxl, pptx, reportlab  # noqa: F401
    HAVE = True
except ImportError:
    HAVE = False


def make(spec, name, *extra):
    d = tempfile.mkdtemp(prefix='tdoc-test-')
    sp = os.path.join(d, 'spec.json')
    with open(sp, 'w', encoding='utf-8') as f:
        json.dump(spec, f)
    out = os.path.join(d, name)
    p = subprocess.run([sys.executable, '-I', os.path.join(HERE, 'make_doc.py'), sp, out, *extra], stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=240)
    res = json.loads(p.stdout.decode().strip().splitlines()[-1])
    return d, out, res, p.returncode


@unittest.skipUnless(HAVE, 'python-docx, openpyxl, python-pptx and reportlab are not installed here')
class MakeDoc(unittest.TestCase):
    def test_docx_has_title_headings_table_and_a_pdf_copy(self):
        spec = {'kind': 'docx', 'title': 'Hotel Cleaning Checklist', 'blocks': [{'type': 'heading', 'text': 'Bathroom', 'level': 1}, {'type': 'checklist', 'items': ['Toilet', 'Sink']},
                {'type': 'heading', 'text': 'Restock', 'level': 2}, {'type': 'table', 'headers': ['Item', 'Qty'], 'rows': [['Towels', '2']]}]}
        d, out, res, rc = make(spec, 'result.docx', '--no-soffice')   # no LibreOffice: the PDF copy comes from reportlab
        self.assertEqual(rc, 0, res)
        doc = docx.Document(out)
        texts = [p.text for p in doc.paragraphs]
        self.assertIn('Hotel Cleaning Checklist', texts)
        self.assertEqual([p.text for p in doc.paragraphs if p.style.name == 'Heading 1'], ['Bathroom'])
        self.assertEqual([p.text for p in doc.paragraphs if p.style.name == 'Heading 2'], ['Restock'])
        self.assertEqual(doc.tables[0].cell(1, 0).text, 'Towels')
        with open(os.path.join(d, 'copy.pdf'), 'rb') as f:
            self.assertEqual(f.read(4), b'%PDF')
        self.assertEqual(res['pdf'], 'copy.pdf')

    def test_xlsx_has_sum_formulas_frozen_header_and_a_table_preview(self):
        spec = {'kind': 'xlsx', 'title': 'Inventory', 'sheets': [{'name': 'Stock', 'headers': ['Item', 'Qty', 'Cost', 'Value'], 'formats': ['text', 'integer', 'money', 'money'],
                'rows': [['Pods', 4, 3.5, '=B{r}*C{r}'], ['Coils', 6, 2, '=B{r}*C{r}']], 'totals': {'label': 'Total', 'columns': ['Qty', 'Value']}}]}
        d, out, res, rc = make(spec, 'result.xlsx')
        self.assertEqual(rc, 0, res)
        ws = openpyxl.load_workbook(out)['Stock']
        self.assertEqual(ws.freeze_panes, 'A2')
        self.assertTrue(ws['A1'].font.bold)
        self.assertEqual(ws['B4'].value, '=SUM(B2:B3)')
        self.assertEqual(ws['D4'].value, '=SUM(D2:D3)')
        self.assertEqual(ws['D2'].value, '=B2*C2')
        self.assertEqual(ws['A4'].value, 'Total')
        self.assertIn('$', ws['C2'].number_format)
        html = open(os.path.join(d, 'preview.html'), encoding='utf-8').read()
        self.assertIn('$14.00', html)       # 4 x 3.50, worked out for the preview
        self.assertIn('<th>Item</th>', html)

    def test_xlsx_preview_escapes_words(self):
        spec = {'kind': 'xlsx', 'title': 'x', 'sheets': [{'name': 'a', 'headers': ['<script>alert(1)</script>'], 'rows': [['<b>x</b>']]}]}
        d, out, res, rc = make(spec, 'result.xlsx')
        html = open(os.path.join(d, 'preview.html'), encoding='utf-8').read()
        self.assertNotIn('<script>', html)
        self.assertNotIn('<b>x</b>', html)

    def test_pptx_is_16_9_with_a_title_slide_and_notes(self):
        spec = {'kind': 'pptx', 'title': 'Classes', 'subtitle': 'Evansville', 'slides': [{'title': 'One', 'bullets': ['a', 'b'], 'notes': 'say hi'}, {'title': 'Two', 'bullets': ['c']}, {'title': 'Three', 'bullets': ['d']}]}
        d, out, res, rc = make(spec, 'result.pptx', '--no-soffice')
        self.assertEqual(rc, 0, res)
        prs = pptx.Presentation(out)
        self.assertEqual(len(prs.slides), 4)                         # the title slide + 3
        self.assertAlmostEqual(prs.slide_width / prs.slide_height, 16 / 9, places=2)
        self.assertEqual(prs.slides[0].shapes.title.text, 'Classes')
        self.assertEqual(prs.slides[1].notes_slide.notes_text_frame.text, 'say hi')
        with open(os.path.join(d, 'copy.pdf'), 'rb') as f:
            self.assertEqual(f.read(4), b'%PDF')

    def test_pdf_starts_with_pdf(self):
        d, out, res, rc = make({'kind': 'pdf', 'title': 'Flyer', 'blocks': [{'type': 'paragraph', 'text': 'Hello'}, {'type': 'bullets', 'items': ['a']}]}, 'result.pdf')
        self.assertEqual(rc, 0, res)
        with open(out, 'rb') as f:
            self.assertEqual(f.read(4), b'%PDF')

    def test_a_plan_with_nothing_in_it_says_so_plainly(self):
        d, out, res, rc = make({'kind': 'docx', 'title': 'Empty'}, 'result.docx')
        self.assertEqual(rc, 1)
        self.assertFalse(res['ok'])
        self.assertIn('nothing in it', res['error'])


if __name__ == '__main__':
    unittest.main()
