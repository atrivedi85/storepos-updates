# home/ — the owner's Mac at home (Studio)

`trivedipos.com/studio` is a private page, only for the site owner. Jobs he starts there (first kind: face swap on his own
photos and videos) run on his own Mac. Photos, videos and the job list stay on the Mac; the website only passes them along.

| Part | Where |
|---|---|
| The page | `cloud/site/studio/` |
| The website side (passes requests to the Mac, keeps nothing) | `cloud/src/studio.js` (inside the Ledger object, like the Back Office) |
| The program on the Mac | `home/agent/trivedi_home.py` (only the Python that comes with macOS) |
| Test (starts the real Mac program with a pretend engine) | `cloud/test/studio.test.mjs` |

## How it connects

The Mac program calls OUT to the website and waits for work. Nothing is opened at the house: no VPN, no router change.
The Mac proves who it is with a key the owner makes on the Studio page. The key is shown once; the website keeps only a
fingerprint of it. **The key goes only in `~/TrivediHome/config.json` on the Mac. Never in this repo, a chat or a note.**

## Setting up a Mac (MacBook Air now, Mac Studio later)

1. In Terminal on the Mac, paste this one line (it downloads the four small files from this repo and starts the setup):
   `mkdir -p ~/TrivediHome/setup && cd ~/TrivediHome/setup && curl -fsSL --remote-name-all "https://raw.githubusercontent.com/atrivedi85/storepos-updates/main/home/agent/{trivedi_home.py,install.sh,config.example.json,com.trivedi.home.plist}" && bash install.sh`
2. It asks for the key: on `trivedipos.com/studio` press **Make the key**, **Copy key**, paste it in Terminal, press Return.
3. The page should now say **Your Mac is connected**.
4. The program starts by itself when the owner signs in to the Mac and keeps the Mac awake. For a Mac that restarts after a
   power cut: System Settings > Users & Groups > "Automatically log in as", and Energy > "Start up automatically after a power failure".

Moving to the new Mac: do steps 1 to 3 there with a **new** key (the old Mac stops being connected), and copy
`~/TrivediHome/data` over if the old jobs should come along.

## The face swap tool ("engine")

`trivedi_home.py` does not do the face swap itself. It runs the tool named in `config.json`:

```json
"engine": {
  "name": "FaceFusion",
  "cwd": "/Users/NAME/facefusion",
  "command": ["/Users/NAME/facefusion/.venv/bin/python", "facefusion.py", "headless-run",
              "--source-paths", "{face}", "--target-path", "{target}", "--output-path", "{output}",
              "--processors", "face_swapper"],
  "fast": [],
  "best": ["--processors", "face_swapper", "face_enhancer"]
}
```

`{face}`, `{target}`, `{output}` are filled in per job. `fast` / `best` are extra words added for the Quality choice.
**NOT tested yet (Dec 13 2026):** the command above is a starting point; the tool's real options must be checked on the Mac
when it is installed. Until `engine` is filled in, the page says the tool is not set up.
`"engine": {"type": "copy"}` is a pretend engine for testing: it hands the same file back unchanged.

Personal use only: the owner's own face, or people who said yes. This is not offered to other accounts
(the usual face-swap models are licensed for non-commercial use only).

`"copyTo": "/Volumes/…"` puts a copy of each finished result in that folder (for example on the NAS).

## TrivediAI (trivedipos.com/ai), added Dec 15 2026

The same program also answers TrivediAI chats. It needs **Ollama** running on the Mac (`http://127.0.0.1:11434`) with at least one model downloaded.

- A question goes: page -> website (`cloud/src/ai.js`, `/api/tai/*`) -> this program (`ai_start`) -> Ollama. The page fetches the answer in pieces (`ai_read`).
- Nothing of a chat is saved, on the website or on the Mac. An answer stays in this program's memory until it is read (10 minutes at most). Chats are kept in the person's own browser.
- Who may use it: the site owner, and each login with **TrivediAI** ticked in trivedipos.com/account > People and logins.
- `config.json` (all optional): `"ollama"` (where Ollama answers), `"aiMax"` (answers written at the same time, default 3), `"aiModels"` (names to offer; empty = every model Ollama has).
- The owner's Mac Studio (Dec 15 2026): Ollama is in /Applications, started by `~/Library/LaunchAgents/com.trivedi.ollama.plist`; model `qwen3-coder-next`. The numbered set-up files Claude ran are in the Mac's `Documents/Trivedi AI`.

## Documents: Word, Excel, PowerPoint, PDF (Dec 19 2026, Trivedi Home 1.22.0)

"Document" in trivedipos.com/ai (everyone with TrivediAI chat; owner, `ai` or `aimedia`; documents do not need the pictures switch). A job on the Mac, kind `doc`, made through `POST /api/tai/doc`
(then the same `/api/tai/media/job`, `/media/cancel` and `/api/tai/file` as pictures; file kinds `result`, `pdf`, `preview`, `previewHtml`).
- `trivedi_home.py` (`op_doc_new`, `doc_plan`, `run_doc`): the chat model (gpt-oss when Ollama has it) plans a JSON outline (format json, one retry).
  The file name is the outline's title in plain words.
- `make_doc.py <spec.json> <out>` builds it with python-docx, openpyxl, python-pptx and reportlab, in the Ad Maker's Python (`doc.python` in config.json, default the
  Ad Maker's). It also writes `copy.pdf` (Word / PowerPoint; LibreOffice if present, else reportlab), `preview.png` (first page) and, for Excel, `preview.html`
  (escaped; served as plain text and shown only in a sandboxed frame). Excel gets real `=SUM` formulas, a frozen bold header and number formats.
- One-time set-up on the Mac: `setup-docs.sh` (installs the packages into `~/TrivediHome/venv`, copies the files, restarts Trivedi Home, makes 4 samples).
  Before that, a Document job says "Documents need a one-time set-up on the Mac."
- Tests: `cloud/test/ai.test.mjs` (stand-in Python) and `home/agent/test_make_doc.py` (real builder; skipped where the packages are missing).
- v1 limits: text only (attached Word / Excel / PDF / text files are read in the browser and sent as words; photos are not read); Gujarati / Hindi in a PDF needs a Unicode font on the Mac.

## Ledger Desk "Look up payees" (Dec 22 2026, Trivedi Home 1.35.0)
`payee_start` / `payee_read` / `payee_stop`: searches each cleaned payee name (DuckDuckGo, about one a second, slower when refused),
opens at most one page, and lets the chat model already in memory pick one of the books' categories. One look-up at a time; it waits
while anybody's chat answer, a picture, video or code job or DeepSeek is running. Never an uncensored model. Nothing is written to
disk. Optional `config.json` `"payee"`: `gap`, `backoff`, `batch`, `idle`, `keep`, `after`, `model`. The website hides the button until
the Mac reports `payeeLookup` (needs 1.35.0 and internet search on).

## The Windows PC helper (trivedi-ai PC, RTX 5080), added Dec 18 2026
The PC is a second helper next to the Mac. It runs the same `trivedi_home.py` with its own key (`cfg.pcKeyHash` on the website),
connected on trivedipos.com/studio ("Connect this PC?", `#pair=<fingerprint>&which=pc`).
- What it does: answers chat with its own model (gpt-oss 20B in Ollama for Windows) and makes new pictures (no photo of his) with
  Z-Image Turbo through `pc_draw.py` (Hugging Face diffusers on the graphics card; same command words as the Mac's draw-things-cli,
  set with `media.cli` = the venv's python.exe and `media.cliPrefix` = pc_draw.py). `media.freeChat`: the chat model is put away
  while a picture is made (16 GB card).
- What stays on the Mac: pictures from his photo ("same person"), videos, ads and the brand kit, Code mode, DeepSeek.
- The website (cloud/src/ai.js) picks the computer; PC job and answer ids start with "pc". If the PC is off, everything goes to the Mac.
- Set-up: `home/agent/setup-pc.ps1` (PowerShell as administrator; asks before each download). Files in C:\TrivediHome; log
  C:\TrivediHome\data\helper-log.txt; starts at sign-in (Task Scheduler "TrivediAI PC helper"); sleep is turned off on mains power.
- Update the helper on the PC: run the set-up again (it re-downloads the three .py files and restarts the task; keeps key and models).

## Code mode's two extra locks (Dec 30 2026; on the Mac after the owner runs file 87)

Owner said "do both" after two weak spots were found in his own Code mode (`code_agent.py`).

- **Protected code.** The owner's master-switch code (CLAUDE.md "Protected code") is now locked in the AI's tools, not only written in a rule file the AI
  cannot read: `PROTECTED_FILES` (two whole files), `PROTECTED_IN` + `PROTECTED_WORDS` (in four more files, every line that names one of the words).
  `replace_text` and `write_file` refuse; `finish` and `make_live` check again (`protected_broken`) and stop the change. Lines inside those functions that
  name none of the words are not covered: keep the word list in step with CLAUDE.md if the protected code grows.
- **Changed code that runs on the Mac** (tests, before/after pictures) gets `safe_env` (no keys or sign-ins from the Mac's environment) and runs through
  `boxed` in the Mac's own sandbox (`sandbox-exec`, rules in `box_profile`): it cannot read Trivedi Home's settings, other people's jobs, the keychains or
  sign-in files, and can talk only to the Mac itself. If the sandbox stops the build or the pictures, that step runs once more without it (still with the
  cut-down environment) and the log says so. `"sandbox": false` in the `code` settings turns it off.
- Tests: `home/agent/test_code_guard.py` (10; the 3 sandbox ones only run on a Mac). Workflow `mac-agent-guard.yml` runs them on GitHub's Mac: passed.
  Not tried: Chrome taking pictures inside the sandbox on the real Mac (that is what the fall-back is for).

