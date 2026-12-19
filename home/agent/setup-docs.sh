#!/bin/bash
# Documents for TrivediAI (Dec 19 2026): Word, Excel, PowerPoint and PDF files. Safe to run again. No password needed; only ~/TrivediHome changes.
#  1. installs python-docx, openpyxl, python-pptx, reportlab (and pymupdf, for the first-page picture) into the private Python ~/TrivediHome/venv
#  2. copies the new Trivedi Home files (make_doc.py, trivedi_home.py) and restarts Trivedi Home
#  3. makes four small samples in the Trivedi AI folder, to check that it works
# Optional: if LibreOffice is on this Mac, the PDF copy of Word / PowerPoint files looks exactly like the file; without it the PDF copy is made another way.
S="$(cd "$(dirname "$0")" && pwd)"; D="$HOME/TrivediHome"; LOG="${1:-$S/setup-docs.txt}"; OUT="$(dirname "$S")"; : > "$LOG"
say() { echo "$@" | tee -a "$LOG"; }
say "start: $(date)"
[ -x "$D/venv/bin/python" ] || { say "RESULT: the Ad Maker is not set up on this Mac yet (run file 15 first)"; exit 1; }
UV="$(command -v uv || true)"; [ -n "$UV" ] || UV="$(python3 -c 'import site,os;print(os.path.join(site.USER_BASE,"bin","uv"))' 2>/dev/null)"
say "== 1. document packages =="
PK="python-docx openpyxl python-pptx reportlab pymupdf"
if [ -x "$UV" ]; then "$UV" pip install --python "$D/venv/bin/python" $PK >>"$LOG" 2>&1
else "$D/venv/bin/python" -m pip install --quiet $PK >>"$LOG" 2>&1; fi \
  && say "installed: $PK" || { say "RESULT: could not install the document packages (see the log)"; exit 1; }
"$D/venv/bin/python" -c 'import docx, openpyxl, pptx, reportlab' >>"$LOG" 2>&1 || { say "RESULT: the packages did not load"; exit 1; }
if command -v soffice >/dev/null 2>&1 || [ -x /Applications/LibreOffice.app/Contents/MacOS/soffice ]; then say "LibreOffice found: PDF copies will look exactly like the files"; else say "LibreOffice not found (fine): PDF copies are made without it"; fi
say "== 2. Trivedi Home =="
for f in make_doc.py trivedi_home.py; do cp "$S/$f" "$D/$f" && say "copied $f"; done
say "version: $(grep -m1 '^VERSION' "$D/trivedi_home.py" | cut -c1-40)"
say "== 3. samples =="
T="$(mktemp -d)"
printf '{"kind":"docx","title":"Setup Test","blocks":[{"type":"heading","text":"It works","level":1},{"type":"checklist","items":["Word file","PDF copy"]}]}' > "$T/a.json"
printf '{"kind":"xlsx","title":"Setup Test","sheets":[{"name":"Test","headers":["Item","Qty"],"formats":["text","integer"],"rows":[["A",2],["B",3]],"totals":{"columns":["Qty"]}}]}' > "$T/b.json"
printf '{"kind":"pptx","title":"Setup Test","slides":[{"title":"It works","bullets":["Slides"]}]}' > "$T/c.json"
printf '{"kind":"pdf","title":"Setup Test","blocks":[{"type":"paragraph","text":"It works."}]}' > "$T/d.json"
for k in a:docx b:xlsx c:pptx d:pdf; do
  f="${k%%:*}"; e="${k##*:}"; mkdir -p "$T/o_$f"
  if "$D/venv/bin/python" "$D/make_doc.py" "$T/$f.json" "$T/o_$f/result.$e" >>"$LOG" 2>&1; then cp "$T/o_$f/result.$e" "$OUT/Document sample.$e" && say "sample made: Document sample.$e"
  else say "warning: the $e sample could not be made (see the log)"; fi
done
launchctl kickstart -k "gui/$(id -u)/com.trivedi.home" >>"$LOG" 2>&1 && say "Trivedi Home restarted"
sleep 4; say "$(tail -1 "$D/home.log" 2>/dev/null | grep -v -i 'key\|token')"
say "RESULT: finished $(date)"
