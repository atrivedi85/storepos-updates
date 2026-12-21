# ai-train: let the AI PC teach itself

This folder lets your AI PC (the one with the RTX 5080) make better versions of its own AI for three jobs:

1. **Bookkeeping**: choosing the category for bank transactions in Ledger Desk.
2. **Ask Hotel Desk**: picking the right lookup for a question.
3. **Reading IDs**: AI Check-in reading a driver license or ID photo.
4. **Guest replies** (added Dec 9, 2026): the "Suggest reply" button in Hotel Desk Guest Messages writes a draft answer to a guest.

After training, it gives the old and new AI the same exam. **It only switches to the new one if the new one is at least 2 points better.** Otherwise nothing changes.

## What it learns from (privacy)

- **Bookkeeping**: your own books, but only if you press **"Teach my AI PC from these books"** in Ledger Desk (owner only). They go straight to the AI PC and are kept only in `data\private\` there. They never go to GitHub or into any log.
- **Ask Hotel Desk**: made-up questions, plus the anonymous question text the website already keeps with names, phone numbers, emails and confirmation numbers removed. A second check here drops any question containing a word that is not an everyday word. **No guest data is ever used.**
- **Guest replies**: made-up conversations (`synth_reply.py`), plus past guest messages and the front desk's replies from Hotel Desk Guest Messages. The website takes out numbers, e-mails, links and every guest and staff name it knows, and drops any message that still has a capitalized word that is not an everyday word (a name it does not know, a street, the hotel's name) or a reply that still has a placeholder (`cloud/src/hotel-reply.js`). `privacy.py clean_replies` does the same checks again here. No hotel name, booking, date or guest goes with them. A hotel can switch this off (Setup > Privacy and Data, "Let the AI learn from guest messages"). The exam checks that a reply has the facts it must ("Checkout is at 11:00 AM"), never promises a refund, free night or upgrade, never asks for a card number or password, and stays short.
- **Reading IDs**: only made-up ID pictures with invented people and invented layouts. No real state artwork or seals. **No real ID is ever used.**

## What you need once

- The AI PC with an NVIDIA driver (you have this) and Ollama (you have this).
- Python 3.11 from python.org (tick "Add python.exe to PATH" and keep the "py launcher").
- Microsoft "Build Tools for Visual Studio" (C++), if the installer asks for it.
- Copy this whole `ai-train` folder to the AI PC, and copy the newer `ledger/ai-pc/ledger-desk-ai.js` over the one in `%LOCALAPPDATA%\Programs\Ledger Desk Server\ledger-ai\`.

## How to use it

1. In Ledger Desk (signed in as the owner) press **Teach my AI PC from these books** for each company you want it to learn from.
2. On the AI PC double-click **`Train AI.cmd`**. The first time it installs things (several minutes, needs the internet). Then it trains and takes the exam. This can take several hours. While it runs, the website's AI answers that it is busy.
3. At the end it prints a plain summary such as "Bookkeeping: old 81% right, new 90% right → using the new one". It is also in `out\report.txt` (and `out\report.json`). The log is `train.log`.

**Every week by itself (optional):** double-click `Train AI weekly.cmd` and press 1. It runs Sundays at 3:00 AM if the PC is on and not asleep. Press 2 to turn it off. It only runs between 10 PM and 7 AM.

**Speech to text (Dec 20 2026):** `Get speech AI.cmd` installs what Whisper needs into the same `.venv` and downloads the speech model once (about 1.6 GB), so the AI PC can turn voice into text (see `ledger/ai-pc/README.md`). It does not change Ollama or any trained model; training stops the speech program to free the graphics card.

## How the new model reaches Ollama (packing)

After practice, the new AI sits in `out\<skill>\merged` as big files (about 15 GB). Newer Ollama (0.40 and later) can no longer pack these by itself, so this folder does it with the free **llama.cpp** tools:

1. **Once:** double-click **`Get AI tools.cmd`**. It downloads about 100 MB from github.com into the `llama.cpp` folder here (one fixed version, the same one Ollama uses). It changes nothing else on the PC. `Train AI.cmd` never downloads these by itself. If you forget, the training still runs; packing then stops with a message that says what to do, and the finished practice is kept so the next run only has to pack it.
2. Each training then makes a model file (`.gguf`), for Reading IDs also a small "picture-reading" file, and gives them to Ollama together with the chat layout the AI was taught. The big temporary files are deleted afterwards.

Two sizes (the file is made smaller so it fits the graphics card):
- **q4_k_m**: smallest (about 5 GB), the normal choice.
- **q8_0**: larger (about 8 GB), almost the same quality. Used automatically if the shrinking program is missing or the disk has less than about 22 GB free (it needs about 10 GB).

Packing needs free disk space on the drive that holds this folder: about 22 GB for q4_k_m. If there is not enough, the message says how much is free.

Where to look when something goes wrong: `train.log` (plain sentences, also what `out\report.txt` shows for a skill that could not be packed) and `out\<skill>\gguf\convert.log` (the technical output of the packing, for the next AI that works here).

## Going back

Open `%LOCALAPPDATA%\Programs\Ledger Desk Server\ledger-ai\config.json` and delete the lines `ledgerModel`, `hotelAskModel`, `idReadModel` or `guestReplyModel` (or make them empty). The AI restarts by itself and uses the plain models again.

## Trying it without risk

`python run_all.py --dry-run` runs everything on a tiny pretend model with made-up books. It changes nothing on the PC.

## For the next AI that works here

Tests: `python3 -m unittest discover -s ai-train/tests` (from the repo root; needs node for the checks against the website code). If the prompts in `ledger/ai-pc/ledger-desk-ai.js` or the hotel tools change, the drift tests fail: update `prompts.py` and run `node --import ./cloud/test/hooks.mjs ai-train/tools/dump_hotel_prompt.mjs` to refresh `hotel_prompt.json`.
Not yet tested on the AI PC: `get_llamacpp.py` (downloads), the real llama.cpp converter on Qwen 2.5 / Qwen 2.5-VL weights, `ollama create` from the GGUF files. Also not tested on a real GPU: Unsloth training, the `.cmd` files on Windows, the real exam. Training time is a guess, not measured.
