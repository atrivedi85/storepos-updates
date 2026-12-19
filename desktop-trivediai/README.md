# TrivediAI Desktop (Windows)

A small Windows program that feels like the Claude desktop app. On the left is the normal TrivediAI chat (the real page
https://trivedipos.com/ai/, same account and chats). On the right is a browser the AI can work in. In the chat, tap **Browser**,
say what to do ("Open the UniFi page and tell me which devices are offline"), and the AI clicks and types in the right-hand
browser while the chat lists every step.

The browser on the right keeps its own sign-ins (Home Assistant, UniFi, Google and so on) between runs.

## Safety rules (built into the app, not only the AI)
- The AI never types into a password box, or a box that looks like a code or number (password, passcode, one-time code,
  verification code, card number, CVV, account or routing number). The app stops, shows "Please type it yourself", and carries on when you press **Continue**.
  Those boxes are also blurred to dots in the picture the AI sees.
- Before anything that looks like saving, sending, deleting, paying, restarting, signing out, installing, updating, creating or adding
  (or any step the AI marks risky) the chat asks **Yes / No**. No is told to the AI and it carries on another way.
- Only web addresses (http, https) can be opened. At most 40 steps per task. **Stop** (button, Esc, or Ctrl+Shift+S) ends it at once.
- While a task runs the browser has an orange border and the toolbar has a big Stop button.
- Only trivedipos.com pages may use the app's buttons. No tracking; nothing is sent anywhere except to trivedipos.com (the AI steps) and the update check on GitHub.

## How a task runs (main.js, lib/)
1. `lib/pagestate.js` reads the browser page: visible text (6000 letters), up to 300 numbered things you can click or type in, and a small picture.
2. `lib/net.js` sends it to `POST /api/tai/agent/step` and polls `GET /api/tai/agent/read?id=` (with the same sign-in as the chat).
3. `lib/agent.js` checks the answer against `lib/safety.js`, then `lib/pane.js` does it with real mouse and keyboard events.
4. Each step is sent to the chat page (`window.trivediDesktop`, see `preload.js`). The website side is in `cloud/site/ai/app.js` ("Browser mode").

## Build and publish
- Nothing to install on a PC: the GitHub Action **desktop-trivediai** builds on GitHub (`windows-latest`).
- To release: raise `version` in `desktop-trivediai/package.json` and push to `main` (it publishes by itself), or run the Action by hand and tick "publish".
  Without "publish" it only builds (the installer is kept as a download on the run page).
- It puts `TrivediAI-Setup.exe`, its `.blockmap` and `latest.yml` (plus a copy with the version in its name) on the release `trivediai-desktop-latest`.
  The installed app checks that release at start and every 6 hours, downloads the update and offers "Restart to update".
- The website footer's "Desktop app" link points at `.../trivediai-desktop-latest/TrivediAI-Setup.exe`.
- The icon files in `build/` are made by `npm run icons` (already committed).

## Tests
`cd desktop-trivediai && npm install && npm test` (page reader on a fake page, safety rules, the loop with a fake server).
Real Electron check: `xvfb-run -a npx electron --no-sandbox test/smoke-electron.cjs` (Linux) or `npx electron test/smoke-electron.cjs` (Windows).
