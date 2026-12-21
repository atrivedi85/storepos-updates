# Ledger Desk AI (`ledger/ai-pc/`)

The AI for trivedipos.com/books runs on the owner's AI PC (the golf sim PC, RTX 4060, Ollama with qwen2.5:7b and qwen2.5vl:7b).
`ledger-desk-ai.js` connects OUT to `wss://trivedipos.com/api/ai-pc?key=…` (no open ports), receives jobs
`{t:'job', id, path, body}` for /api/ai/categorize, ask, check, explain, review, document and **statement-page** (one page of a scanned bank statement, vision model, copies the printed numbers; the website does the adding up), runs them one at a time on Ollama,
and answers `{t:'done', id, result|error}`. It sends `{t:'status'}` every 2 minutes and `{t:'ping'}` every 30 s, and reconnects by itself.
The jobs are the same functions as Ledger Desk Server 2.0 (`server-pc/server.js`), Ollama only.

Installed on the AI PC in `%LOCALAPPDATA%\Programs\Ledger Desk Server\ledger-ai\` and run with that folder's Electron runtime
(`ELECTRON_RUN_AS_NODE=1`, via `run-ai.vbs`). `Start Ledger Desk AI.cmd` (run once) adds a Startup shortcut and starts it.
`config.json` (never in git) holds the AI PC key. The website only stores its SHA-256; make a new key with
`POST /api/admin/ai-key` as the owner (this disconnects the old one). Log: `ledger-desk-ai.log` next to the script.

**Updating this program:** `ledger-desk-ai.js` lives on the AI PC (not pulled from GitHub by itself). To get a newer version (for example the one that adds scanned statements, `/api/ai/statement-page`),
copy the new `ledger/ai-pc/ledger-desk-ai.js` over the one in `%LOCALAPPDATA%\Programs\Ledger Desk Server\ledger-ai\`. It notices its own file changed and restarts within about 10-15 seconds (`run-ai.vbs` starts it again); keep `config.json` as it is.
Until then the website says "the Ledger Desk AI program on your AI PC is too old to read scanned statements". The vision model must be installed: `ollama pull qwen2.5vl:7b` (the check pictures already need it).

## Self-training (added 2026-12-03)

The AI PC can teach itself better models for bookkeeping, "Ask Hotel Desk" and reading IDs. All of it is in `ai-train/` (read `ai-train/README.md`); this program only does its part:

- **Dec 9, 2026**: new job `/api/ai/reply` (Hotel Desk Guest Messages "Suggest reply"; the status says `reply: true` so the website knows this program has it) and the export kind `replies` for `ai-train`. Model setting `guestReplyModel` (empty = `textModel`). Copy the new file onto the AI PC as above; until then Hotel Desk says the AI PC needs its program updated.
- `config.json` may now name the model for each skill: `ledgerModel`, `hotelAskModel`, `idReadModel`, `guestReplyModel` (empty = the plain `textModel` / `visionModel`). If a named model is not installed in Ollama, the program quietly uses the plain model. `ai-train/evaluate.py` sets these only when the new model beat the old one by 2 points or more. To go back, empty the value (or delete the line) and save; the program restarts by itself.
- Job `/api/ai/train-collect` (the owner's "Teach my AI PC from these books" button in Ledger Desk) saves the owner's categorized transactions in `data/private/` on the AI PC only.
- Websocket `{t:'train-export', kind:'hotel'}` (asked for by `ai-train` through a request file, checked every 8 s) returns anonymous, re-masked "Ask Hotel Desk" questions; owner-only on the website, 1 per minute, 12 per hour. No guest data is ever included.
- While training runs, `data/training.lock` exists (valid 12 hours) and website AI jobs get a plain "the AI is teaching itself, try again later" answer.
- Copy the new `ledger-desk-ai.js` onto the AI PC like any update (see above).

## Speech to text (added 2026-12-20, branch `speech-ai`)

- New job `/api/ai/transcribe`: body `{ audio: <base64 of a 16 kHz mono 16-bit WAV, at most 3 minutes>, hint?: 'Room 214, King, Maria', lang?: 'en' }`, answer `{ text }`. The status reports `transcribe: true` when the trainer's private Python (`..\ai-train\.venv\Scripts\python.exe`, or `whisperPython` in `config.json`) and `whisper_worker.py` (next to this file, or `whisperWorker`) are there.
- Engine: Whisper large-v3-turbo through Hugging Face transformers (`whisper_worker.py`), fp16 on the graphics card, CPU if there is none. The worker is started at the first job, stays loaded, is restarted if it dies, is stopped while training runs (frees the graphics card), after 30 minutes without use and when this program exits. A job times out after 120 s.
- Privacy: the audio is written to a temp file only while the worker reads it, then deleted. Neither the audio nor the words are logged (only "done /api/ai/transcribe 1.2 s").
- Set up: copy `ledger-desk-ai.js` **and** `whisper_worker.py` to `ledger-ai\`, then double-click `ai-train\Get speech AI.cmd` once (installs what is missing into the `.venv`, downloads about 1.6 GB). Test: `cloud/test/ai-pc-speech.test.mjs` (fake worker, no real model).
