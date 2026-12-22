# Trivedi POS — Store POS, Ledger Desk and trivedipos.com

Everything we built lives here: the **Store POS** cash register (Windows, Android tablet, web back office),
**Ledger Desk** accounting, and the **trivedipos.com** website and server.
Program code only — never store data, sales, customers, card numbers, PINs, passwords or private keys.

The same files are copied to the NAS master folder `Y:\Vape & Smoke Studio POS\POS and LedgerDesk\`
after every change, so the NAS always has the complete, current set.

## Protected code — do not change without the owner's OK (owner's rule, Dec 20 2026)

The owner turns these on or off himself. Today: the master's **Hotels → Edit hotel** switch "Delete button in report and then payments by type (cash, Visa, MC, Amex...)" (`payDelete`), the red **DELETE** button on Hotel Desk **Reports > Payments by Type** it controls, and the **Master key** the master types to change a switch. Only the master may see or change them; never give a hotel's owner, manager or staff a way to change them. Details and the file list: `HANDOFF.md` → "Protected code".

## Map — what is where

| Folder | What it is | Read |
|---|---|---|
| `source/app/` | **Store POS** program: `index.html` (all screens), `main.js` (Windows engine: database, printing, Cloud Sync), `preload.js`, `android-shim.js` (tablet bridge), `web-shim.js` (web back office bridge), `lib/` (PDF reader) | `source/README.md` |
| `source/tools/` | `build_update.py` — makes a `.posupdate` file | `source/README.md` |
| `source/installer/` | the old zip installer scripts (still used for the Vape edition on the NAS) | |
| `installer/` | settings for the new one-file Windows installer `StorePOS-Setup.exe` | `installer/README.md` |
| `android/` | Android tablet app (Google Play: "Store POS - Retail Register") | `android/README.md` |
| `cloud/` | **trivedipos.com**: home page, download page, Cloud Sync server, Ledger Desk server | `cloud/README.md` |
| `ledger/app/` | **Ledger Desk** screens (website version, served at trivedipos.com/books) | `ledger/README.md` |
| `hotel/app/` | **Hotel Desk** screens (hotel front desk, served at trivedipos.com/hotel); the server is `cloud/src/hotel.js` + `hotel-core.js` | `hotel/README.md` |
| `pdfstudio/` | **PdfStudio** PDF editor: desktop app + web version at trivedipos.com/pdfstudio (sign in with Ledger Desk); published by `pdfstudio.yml` | `pdfstudio/README.md` |
| `draftstudio/` | **DraftStudio** drafting (CAD) program in the browser at trivedipos.com/draft: the open-source CADCraft, built and published by `draftstudio.yml`, behind the Trivedi account | `draftstudio/README.md` |
| `cloud/site/flyfast/` + `cloud/src/flyfast.js` | **FlyFast** transport / LR booking system at trivedipos.com/flyfast (web only, Trivedi account, app switch `fly`); test `cloud/test/flyfast.test.mjs` | `cloud/README.md` (FlyFast) |
| `cloud/site/studio/` + `cloud/src/studio.js` + `home/` | **Studio** at trivedipos.com/studio: the site owner's private page for jobs on his own Mac at home (face swap, personal use). Files stay on the Mac; test `cloud/test/studio.test.mjs` | `home/README.md` |
| `cloud/site/math/` | **Math Quest**, the free math adventure game at trivedipos.com/math (grades 1 to 6, no sign-in, no server calls; saved only on the child's device). Tests `cloud/test/mathquest-*.mjs` | |
| `ledger/server-pc/` | the old Ledger Desk Server from the golf sim PC (kept for reference) | `ledger/README.md` |
| `updates/` + `latest.json` | every released Store POS update; registers check `latest.json` automatically | `updates/README.md` |
| `docs/` | Google Play pictures and the privacy policy page (GitHub Pages) | |
| `.github/workflows/` | automatic builds: `cloud.yml` (website), `pdfstudio.yml` (PdfStudio web), `windows.yml` (installer), `android.yml` (tablet app) | below |

## Live addresses

- https://trivedipos.com — home page
- https://trivedipos.com/download — Store POS for Windows (needs an owner code = license key)
- https://trivedipos.com/pos — Store POS back office (sign in with your Trivedi account; a Cloud code from the store PC still works)
- https://trivedipos.com/account — My account: password, two-step sign-in, signed-in devices, my stores
- https://trivedipos.com/books — Ledger Desk (invite only)
- https://trivedipos.com/hotel — Hotel Desk (logins made by the hotel's manager)
- https://trivedipos.com/flyfast — FlyFast transport / LR booking (people are added by the company owner in Masters → People)
- Updates for registers: `https://raw.githubusercontent.com/atrivedi85/storepos-updates/main/latest.json`

## How to make a change (checklist)

1. Change the files (Store POS in `source/app/`, Ledger Desk in `ledger/app/`, Hotel Desk in `hotel/app/`, website/server in `cloud/`).
2. Test it (see the test tools in the NAS backup, `4 - Test and build tools.zip`).
3. Store POS change? Raise the version in `source/app/package.json`, then
   `python3 source/tools/build_update.py source/app updates "what changed"`,
   move `updates/latest.json` to the top (url `updates/<file>`, keep `"cloudUrl": "https://trivedipos.com"`).
4. Commit and push to GitHub. The automatic builds then:
   - publish the website (`cloud.yml`) — about 1 minute,
   - build `StorePOS-Setup.exe` for the download page (`windows.yml`) — about 3 minutes,
   - build the Android app (`android.yml`).
5. Copy the new `.posupdate` to the NAS `Updates\` folder (and a "NEWEST UPDATE - …" copy at the top).
6. Refresh the NAS master folder (`POS and LedgerDesk`) and the project notes.

## Secrets (stored in GitHub → Settings → Secrets → Actions, never in files)

`CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `ANDROID_KEYSTORE_B64`, `ANDROID_KEYSTORE_PASS`.
Private keys live only on the NAS in the `(PRIVATE - do not share)` folders.

## One Trivedi account (how accounts work)

There is one kind of login on trivedipos.com: the Ledger Desk login. It also opens PdfStudio and the Store POS back office, and the same account button (top-right) is on every page.
A store belongs to an account (the owner links it once from the store PC: Settings → Tablets → Link to my Trivedi account). The owner adds people by email from the back office (Settings → Members) with a role: Owner, Manager, Cashier or Reports only. Removing someone cuts them off at once. The server never holds a store key in plain: each person has their own locked copy that only their password can open. Details: `cloud/README.md` and `source/README.md`.
