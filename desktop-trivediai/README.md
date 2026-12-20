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
- Only web addresses (http, https) can be opened. At most 40 steps per task (60 in Code and Computer mode). **Stop** (button, Esc, or Ctrl+Shift+S) ends it at once.
- While a task runs the browser has an orange border and the toolbar has a big Stop button.
- Only trivedipos.com pages may use the app's buttons. No tracking; nothing is sent anywhere except to trivedipos.com (the AI steps) and the update check on GitHub.

## How a task runs (main.js, lib/)
1. `lib/pagestate.js` reads the browser page: visible text (6000 letters), up to 300 numbered things you can click or type in, and a small picture.
2. `lib/net.js` sends it to `POST /api/tai/agent/step` and polls `GET /api/tai/agent/read?id=` (with the same sign-in as the chat).
3. `lib/agent.js` checks the answer against `lib/safety.js`, then `lib/pane.js` does it with real mouse and keyboard events.
4. Each step is sent to the chat page (`window.trivediDesktop`, see `preload.js`). The website side is in `cloud/site/ai/app.js` ("Browser mode").

## Code mode (0.2.0): build a website or small app in a folder on this PC
In the chat, tap **Code** (shown only when the owner has turned it on for the account) and say what to build. The AI writes the files into
`Documents\TrivediAI Projects\<name>\` (one chat = one project; a second message in the same chat changes the same project; the folder name comes from the first message).
- `lib/builder.js` is the loop (up to 60 steps). Each step it sends the file list (no node_modules, .git, dist/build, files over 200 KB, pictures and other binary files),
  the text of files the AI asked to read plus key files (index.html, package.json, README.md, main file; up to 300000 letters), and what the last command printed, to `POST /api/tai/build/step`, then polls `GET /api/tai/build/read?id=`.
- Actions: write, edit, read (applied at once, only inside the project folder), delete (asks Yes/No), run (always asks Yes/No and shows the exact command; "Yes, and don't ask again for this" lasts until the app closes), preview, ask_user, done.
- `lib/safety.js` `safeProjectPath`: no `..`, no full paths, no drive letters or ":" in names, no links that lead outside, and the AI may not create .exe .bat .cmd .ps1 .vbs .scr .dll files.
- `lib/runner.js` runs commands (Windows: cmd.exe /d /s /c, no window, 10 minute limit, last 8000 letters kept). A command still running after 15 s is treated as a server: it keeps running in the background and is stopped when a new run starts, on Stop, or when the next task starts (after a finished task that showed it in the preview it keeps running until the next task or the app closes).
- Preview: an .html file inside the project (file://, the browser pane refuses other file:// pages) or a localhost address.
- Stop / Esc / Ctrl+Shift+S ends the task and kills the running command. The pane gets the orange border while it works.
- Tests: `test/builder.test.mjs` (fake server + temp folder).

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

## Computer mode (0.3.0): the AI uses your whole PC
In the chat, tap **Computer** (shown only when the owner turned on "TrivediAI desktop helpers" for the login; Browser mode needs the same switch) and say what to do ("Open Notepad and write a shopping list").
The AI looks at a picture of the whole screen and clicks, types and presses keys in any program, step by step (up to 60 steps).
- While it works the TrivediAI window steps aside so the AI sees the real desktop. A dark bar at the top centre says "TrivediAI is using your computer" with a Stop button, and a thin orange border runs round the screen. Both are hidden from the AI's picture and the border lets your mouse through.
- **Stop**: the bar's button, or **Ctrl+Shift+F12** from anywhere. If you move the mouse yourself (more than 150 pixels) it pauses and asks "Do you want to take over? Continue / Stop".
- It asks **Yes / No** (the chat window comes back for the question) before anything risky, before the keys Enter, Ctrl+S, Delete and Alt+F4, and before opening a program. It never types passwords, codes or card numbers: it asks you to type them. It cannot click a Windows security prompt (UAC); it asks you.
- Windows only. `lib/computer.js` is the loop; `lib/wininput.js` keeps one hidden PowerShell open with a small C# class (user32 SetCursorPos / SendInput; no native npm modules) and gets one line per action; `lib/screen.js` takes the picture (JPEG about 1280 wide) and reports the REAL screen size (points times the Windows scale, so 150 % works); the AI answers positions as 0-1000 numbers across the picture, which are turned into real pixels. `lib/overlay.js` makes the bar and the border.
- Server side: `POST /api/tai/agent/step` with `mode: 'screen'` (`cloud/src/ai.js`); the Mac's brain is `screen_*` in `home/agent/trivedi_home.py` (1.19.0, qwen3-vl).

## Files mode (0.4.0): the AI works with files and folders on your PC
In the chat, tap **Files** (same switch as Browser and Computer), press **Choose folder** (a Windows window "Choose a folder for the AI"; you can add up to 5 folders, remembered per chat) and say what to do: "Sort my Downloads by type", "Rename these photos by date", "Summarize the PDFs in this folder", "Make a list of what is in this folder as a CSV".
- The AI can only touch things inside the folders you chose. Windows, Program Files, ProgramData, AppData, a whole drive and your whole user folder cannot be chosen. `..`, full paths and links that lead outside are refused.
- It asks Yes / No before it moves, renames or deletes. Deleted files go to the Recycle Bin. It never overwrites: a taken name gets " (2)". For a big job (more than 20 files) it shows ONE plan ("The AI wants to move 143 files: ...") and you say Yes once; the app refuses a 21st single change and asks the AI to use a plan.
- **Put everything back** (on the finished bubble) reverses the task's moves, renames, copies, new files and new folders. It works until the app is closed. Files deleted to the Recycle Bin are restored from there.
- It reads text, CSV, JSON, HTML, MD and PDFs that contain text (`lib/pdftext.js`, a small pure-JS reader). Pictures, Word and Excel are not read yet.
- Code: `lib/files.js` (the loop, 80 steps; `rootProblem()` is the "which folders are allowed" rule, testable for Windows on any OS), `main.js` (dialog, per-chat folders in `files-folders.json`, undo), `test/files.test.mjs`.
- Server side: `POST /api/tai/files/step` and `GET /api/tai/files/read` (`cloud/src/ai.js`); the Mac's brain is `files_*` in `home/agent/trivedi_home.py` (1.21.0, gpt-oss:120b, config key `files.model`).

- Chat takes over (0.6.1): the chat AI can start the same Browser / Computer task by itself (`use_browser` / `use_computer` on the Mac, 1.28.0; the page calls `sendBrowser` / `sendComputer`). The Browser helper's own Escape key no longer stops its own task (`synthetic` in `lib/pane.js`, `inputKeys` in `main.js`). `test/e2e-electron.cjs` runs a whole Browser task against a fake site with a scripted brain (`test/e2e-hook.js`) and takes one Computer-mode screen picture.
- Icon-only menus (0.6.2): unnamed items get `(icon: ...)` hints in `lib/pagestate.js`; `lib/marks.js` draws numbered badges (same numbers as ELEMENTS) for the screenshot and removes them at once; the `hover` action shows tooltips (`tooltip` in the page read).
- Tabs (0.6.0): the browser on the right has a tab strip (up to 12 tabs; `lib/tabs.js` is the list, `main.js` keeps one page view per tab, all in the same `persist:tai-browser` session). Ctrl+T / Ctrl+W / Ctrl+Tab / Ctrl+Shift+Tab, middle-click or Ctrl+click and target=_blank open tabs. A page the chat writes opens in a tab named after it; the same name re-uses its tab. Browser mode, Computer/screen and the page check all use `activeTab()`. Open web tabs (addresses only) come back after a restart (`tabs.json` in the app data folder).
- Code previews in their own tab (0.6.5): a project page or localhost address the Code helper shows opens in a new tab (`showCodePreview`, `codeKey` in `lib/tabs.js`); the same page reloads that tab; with 12 tabs only a preview tab is re-used, an ordinary tab is never closed. Publishing (Action, "publish") waits for the build and the Windows e2e test (job `publish`).
- Preview pages (0.5.2): each page name the chat shows gets its own address `taipage://<name>-<code>/` (served by `lib/preview.js` in the pane's session), so saved data is kept per page. Toolbar "Clear data" forgets one page's data.
