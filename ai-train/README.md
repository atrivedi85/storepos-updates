# ai-train: let the AI PC teach itself

This folder lets your AI PC (the one with the RTX 5080) make better versions of its own AI for three jobs:

1. **Bookkeeping**: choosing the category for bank transactions in Ledger Desk.
2. **Ask Hotel Desk**: picking the right lookup for a question.
3. **Reading IDs**: AI Check-in reading a driver license or ID photo.

After training, it gives the old and new AI the same exam. **It only switches to the new one if the new one is at least 2 points better.** Otherwise nothing changes.

## What it learns from (privacy)

- **Bookkeeping**: your own books, but only if you press **"Teach my AI PC from these books"** in Ledger Desk (owner only). They go straight to the AI PC and are kept only in `data\private\` there. They never go to GitHub or into any log.
- **Ask Hotel Desk**: made-up questions, plus the anonymous question text the website already keeps with names, phone numbers, emails and confirmation numbers removed. A second check here drops any question containing a word that is not an everyday word. **No guest data is ever used.**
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

## Going back

Open `%LOCALAPPDATA%\Programs\Ledger Desk Server\ledger-ai\config.json` and delete the lines `ledgerModel`, `hotelAskModel` or `idReadModel` (or make them empty). The AI restarts by itself and uses the plain models again.

## Trying it without risk

`python run_all.py --dry-run` runs everything on a tiny pretend model with made-up books. It changes nothing on the PC.

## For the next AI that works here

Tests: `python3 -m unittest discover -s ai-train/tests` (from the repo root; needs node for the checks against the website code). If the prompts in `ledger/ai-pc/ledger-desk-ai.js` or the hotel tools change, the drift tests fail: update `prompts.py` and run `node --import ./cloud/test/hooks.mjs ai-train/tools/dump_hotel_prompt.mjs` to refresh `hotel_prompt.json`.
Not yet tested on a real GPU: Unsloth training, `ollama create`, the `.cmd` files on Windows, the real exam. Training time is a guess, not measured.
