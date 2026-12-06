# DraftStudio (trivedipos.com/draft)

A 2D / 3D drafting program (AutoCAD style) that runs in the browser. Sign-in is the Trivedi account, the same as PdfStudio;
the owner turns it on or off per person in Ledger Desk > Logins (switch "DraftStudio", key `draft`).

**It is the open-source program CADCraft** (https://github.com/storytold/cadcraft, MIT or Apache-2.0), built unchanged from a pinned
commit. Nothing of its source is copied into this repo. Only the web page around it is ours (`web/index.html`: our name, no ArtCraft
names or logos, which are their trademarks). Its licence files are published with the app at `/draft/licenses/`.

| What | Where |
|---|---|
| Which CADCraft version is built | `cadcraft.rev` (a full commit id; now release v0.21.0). To update: put the commit id of a newer **release tag** there and push (the tip of their main branch did not compile for the web on Dec 5). |
| The page around the program | `web/index.html` |
| The sign-in check + file server | `worker/index.js` (Cloudflare Worker `draftstudio`, routes `trivedipos.com/draft*`) |
| Build + publish | `.github/workflows/draftstudio.yml` (runs on a push that changes `draftstudio/**`; about 15-25 minutes) |

How a request is checked: the Worker asks Ledger Desk (`/api/me`, through the service binding, with the visitor's own cookie) who is
signed in. Not signed in -> the sign-in page (and back). DraftStudio switched off for that login -> a short "turned off" page.
Drawings stay in the visitor's browser: Open reads a file from their computer, Save downloads one. Nothing is stored on the website.
