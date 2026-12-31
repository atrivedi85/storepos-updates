# Ledger Desk AI (`ledger/ai-pc/`)

The AI for trivedipos.com/books and for Hotel Desk runs on the owner's AI PC ("trivediai", RTX 5080 with 16 GB, Ollama with qwen2.5:7b and qwen2.5vl:7b).
`ledger-desk-ai.js` connects OUT to `wss://trivedipos.com/api/ai-pc?key=…` (no open ports), receives jobs
`{t:'job', id, path, body}` for /api/ai/categorize, ask, check, explain, review, document and **statement-page** (one page of a scanned bank statement, vision model, copies the printed numbers; the website does the adding up), runs them one at a time on Ollama,
and answers `{t:'done', id, result|error}`. It sends `{t:'status'}` every 2 minutes and `{t:'ping'}` every 30 s, and reconnects by itself.
The jobs are the same functions as Ledger Desk Server 2.0 (`server-pc/server.js`), Ollama only.

Installed on the AI PC in `%LOCALAPPDATA%\Programs\Ledger Desk Server\ledger-ai\` and run with that folder's Electron runtime
(`ELECTRON_RUN_AS_NODE=1`, via `run-ai.vbs`). `Start Ledger Desk AI.cmd` (run once) adds a Startup shortcut and starts it.
`config.json` (never in git) holds the AI PC key. The website only stores its SHA-256; make a new key with
`POST /api/admin/ai-key` as the owner (this disconnects the old one). Log: `ledger-desk-ai.log` next to the script.

**Version 3 (Dec 23, 2026), optional copy:** answers `{t:'load'}` for Ledger Desk's "How busy is the AI computer?" panel with graphics use and memory
(`nvidia-smi`), processor, memory and the loaded model (Ollama `/api/ps`). Numbers only, at once, not in the job line, 2 s limit, silent without `nvidia-smi`.

**Version 4 (Dec 24, 2026):** two changes, both for Hotel Desk.
- New job `/api/ai/copy-list` `{image, prompt}` -> `{text, cut}`: copies a printed list (a hotel's room list) off one photo, line by line, plain text, room for about 60 rows
  (`num_predict` 3000, `num_ctx` 8192 like the other picture jobs). Local picture model only, one JPEG, nothing kept; the log says only that it ran. The answer is read
  as it is written and stopped when it starts repeating itself (`cut: true`: maybe not complete). The status says `copyList: true`.
- A job the website marks `urgent` (every Hotel Desk job: someone is waiting at a front desk) goes ahead of jobs still **waiting**. It never stops the running job, and after
  3 in a row one waiting other job gets its turn. The program sends `{t:'start', id}` when it takes a job, for the busy panel.

Until the PC has version 4, Hotel Desk still reads a room list on this PC: it cuts the photo into small strips and uses the old picture job (slower, asks more questions).

## Owner's steps: update the AI PC to version 4

Do this once, on the AI PC, **after** the change is live on the website. It takes about five minutes.
1. On the AI PC open Chrome and go to `https://trivedipos.com/ai-pc/ledger-desk-ai.js`. Press **Ctrl+S**. In "Save as type" choose **All files**, keep the name `ledger-desk-ai.js`, and save it to Downloads.
2. Press the **Windows key + R**, paste `%LOCALAPPDATA%\Programs\Ledger Desk Server\ledger-ai` and press **Enter**. A folder opens.
3. In that folder, rename `ledger-desk-ai.js` to `ledger-desk-ai.old.js` (if an older `.old` one is there, delete that one first). Do not touch `config.json`.
4. Move the new `ledger-desk-ai.js` from Downloads into the folder.
5. Wait one minute. If nothing happens, double-click **Start Ledger Desk AI.cmd** (or restart the PC).
6. Open `ledger-desk-ai.log` in the same folder. At the bottom you should see `Ledger Desk AI version 4.` and then `connected`.

If something is wrong: delete the new file and rename `ledger-desk-ai.old.js` back to `ledger-desk-ai.js`.

## Updating this program (by hand)

**The owner copies `ledger-desk-ai.js` onto the AI PC by hand** (his decision, Dec 21 2026). Self-update is built in but **OFF**: with no
`"autoUpdate": true` in `config.json` the program never asks the website for a version and downloads nothing.

After a change is live, on the AI PC:
1. Open `https://trivedipos.com/ai-pc/ledger-desk-ai.js` in the browser and press Ctrl+S. Save it as `ledger-desk-ai.js` (Save as type: All files).
2. Press Windows key + R, paste `%LOCALAPPDATA%\Programs\Ledger Desk Server\ledger-ai` and press Enter.
3. Rename the old `ledger-desk-ai.js` to `ledger-desk-ai.old.js` (replace an earlier `.old` one), then move the new one in. Do not touch `config.json`.
4. If it does not restart by itself within a minute, double-click `Start Ledger Desk AI.cmd` (or restart the PC).
5. Open `ledger-desk-ai.log`: the last lines should show the new version number and `connected`.

`whisper_worker.py` and `ai-train/` are copied the same way. The vision model must be installed for pictures and scanned statements: `ollama pull qwen2.5vl:7b`.

### Self-update (off; only if the owner asks for it)
With `"autoUpdate": true` in `config.json` the program reads `https://trivedipos.com/ai-pc/version.json` (made by `cloud/build-public.sh`) at start and once a day.
A higher `PROGRAM_VERSION` is downloaded from the same site over HTTPS, checked against its size and SHA-256, tried with `--self-test`, swapped in, and
`run-ai.vbs` starts it; never while a job or training is running. There is no signature, so whoever can publish the website could then change this program.
The old file is kept as `ledger-desk-ai.previous.js` and put back if the new one stops more than 3 times in its first minute. A file edited on the AI PC is not overwritten.
Raise `PROGRAM_VERSION` (top of the file) with every change, so the log shows which copy is running.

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
