# Restaurant Desk (working name): our own restaurant POS

This folder is our own copy of the open-source project **FloCafe**
(<https://github.com/FreeOpenSourcePOS/FloCafe>), taken on Dec 22 2026 at FloCafe commit `fe36181`
(version 3.19.5). FloCafe is under the MIT License. The file `LICENSE` in this folder is FloCafe's
license and copyright notice ("Copyright (c) 2025-2026 FloCafe Contributors"). **Keep that file.**
It is the one condition for using their code. Everything we add is ours.

Status: NOT live, NOT on main, nothing installed anywhere. Branch `restaurant-pos`.

What a restaurant gets: one Windows PC at the counter runs the program (register, database,
printers; works without internet). Android tablets on the restaurant's Wi-Fi are the servers'
order pads (port 3003) and the kitchen screen (port 3002).

Changes from FloCafe so far:

- Fonts are packed inside the app (`geist` package) instead of being fetched from Google when
  the screens are built (`frontend/src/app/layout.tsx`, `frontend/src/app/server-standalone/layout.tsx`).
- The name, logo and app id are ours. Change the name in `shared/our-build.ts`, `package.json` and the
  translations (`frontend/src/lib/i18n/messages`).
- Everything FloCafe runs online is switched off in `shared/our-build.ts`: analytics, their cloud,
  phone app link, ordering gateway, AI credits, support tickets, review and donation prompts, tax-pack
  downloads and automatic updates. The test `npm run test:our-build-privacy` guards this.
- FloCafe's `.github` folder (their build robots) is kept, switched off, in `upstream-github/`.

Our version number is in `package.json` (and `package-lock.json`) and starts at `1.0.0-test.1`; it is not
FloCafe's 3.19.5, which is kept as `UPSTREAM_BASE_VERSION` in `shared/our-build.ts` because tax packs ask for it.
The tablet app has its own in `android-restaurant/version.txt`.

How to put a new test download on GitHub (nothing is published by an ordinary push):

1. Raise the version in the code (Windows: `package.json` and `package-lock.json`; tablet: `version.txt`) and push to `restaurant-pos`.
2. Write the same version behind `windows:` or `tablet:` in `PUBLISH.txt` and push that to `restaurant-pos`.
3. The build runs all tests, installs and starts the app, and only when everything passed puts it on the release
   `restaurant-windows-latest` (`RestaurantDesk-Setup.exe`, `restaurant-windows.json`) or `restaurant-tablet-latest`
   (`RestaurantDesk-tablet.apk`, `restaurant-tablet.json`). The same version from another commit is refused.

How to run it for a look (any PC with Node 22):
`npm ci`, `npm run build`, `npm run build:frontend`, then `node scripts/docs/demo-server.cjs`
and open <http://localhost:3101> (sample café, logins are printed on screen).

FloCafe's own rules for working in this code are in `AGENTS.md` here. Read them before changing anything.
The look we are aiming for is in `DESIGN-GUIDE.md`.
