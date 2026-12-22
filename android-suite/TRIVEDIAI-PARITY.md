# TrivediAI: the separate Android app (1.0.8) compared with the all-in-one app

"How checked": **code** = read in the native app's sources and the website's code; **test** = automated test in this folder (rules, page helper, or test phone with made-up pages).
Nothing here has been tried signed in on a real phone with the live Mac. **Do that before retiring the separate app.**

| Feature | Native app | All-in-one | How checked |
| --- | --- | --- | --- |
| Sign in through the website page | yes | yes, once for all three | code; signed-out page on test phone |
| Account without TrivediAI | "no access" screen | yes: greyed card on Home | test |
| Chat, streaming answers, Stop | yes | yes | code (same website) |
| Model picker | yes | yes | code |
| "Mac: Busy / Ready" gauge and panel | yes | yes (also a line on Home) | code, test |
| Modes: Chat, Ad, Document | yes | yes | code |
| Modes: Browser, Computer, Files, Code-on-this-PC | no (Windows desktop only) | no (same) | code |
| TrivediAI Code (owner): projects, photos, voice, steps, diffs, Make it live | yes | yes, the /ai/code page | code |
| Pictures and videos from chat, shapes, lengths, Change this, Try again, Cancel | yes | yes | code |
| Ads: plan review, voices, own recording, Brand kit | yes (Brand kit also in top bar) | yes with a note: Brand kit button is in Ad mode | code |
| Documents: Word, Excel, PowerPoint, PDF, preview, Open, Share | yes | yes with a note: Download, then the app's "Open / Share" bar | code |
| File cards: Print / Save as PDF, Word, Excel, CSV, change words in a PDF | yes | yes | code; printing helper |
| Web pages: Open page, Share, Save, Ask for a change | yes | yes with a note: Back closes the preview; type the change in the box | test (preview window) |
| Code folded, "Show code in answers", Copy, Download, Share | yes | yes with a note: Share a code block by downloading it first | code |
| Charts, Share as PNG, Copy CSV | yes | yes with a note: PNG downloads, then Share; CSV downloads | code |
| Attach photos, files (PDF, Word, Excel, PowerPoint, text), video, voice recording | yes | yes | code |
| Take a photo | yes | yes, opens the camera directly (a photo is lost if Android closes the app while the camera is open) | code |
| Voice typing: English, Gujarati, Hindi | yes (phone's recognizer) | yes (same recognizer, through the app) | code, test (page side) |
| Listen (read aloud, skips code) | yes | yes (phone's voice) | code, test |
| Copy, Share, Ask again under an answer | yes | yes, added by the app | code; needs a real signed-in check |
| Long-press to copy your own message | yes | yes (select and copy) | code |
| Fix spelling as I type, Did you mean | yes (phone's checker) | yes (website's checker) | code |
| Chat history, delete, Move to project | yes | yes (buttons always visible on touch) | code |
| Search chats | yes | yes, added by the app | code; needs a real signed-in check |
| Projects with notes | yes | yes | code |
| Scheduled tasks (run now, pause, delete) | yes | yes | code |
| Memory | yes | yes | code |
| Your apps switches and source chips | yes | yes | code |
| Saved chats across devices | yes | yes | code |
| Notice when a picture, video, ad or document is ready | yes, every 15 min | yes, every 15 min (after a phone restart, from the next time the app is opened) | test (reporting and words); the real notice needs a signed-in check |
| Notice for scheduled-task answers | no | no (dot in the list, as before) | code |
| Share from other apps (photos, PDF, Office files, text) | yes | yes, entry named "TrivediAI" (25 MB at most) | test phone: entry is registered and the hand-over to a made-up page works; not tried from another app |
| Widgets, home-screen shortcuts, Google sign-in, profile picker, rename chat | none | none | code search |

Differences in look: chat is the website's screen, not the native one.

## PdfStudio: its Android app compared with the all-in-one app

| Feature | All-in-one | How checked |
| --- | --- | --- |
| "Open with PdfStudio" for PDFs, share PDFs and photos | yes | test phone: entry is registered and the hand-over to a made-up page works; not tried from another app |
| Save to Downloads, share, print | yes | test (save); code |
| Scanner (camera), e-signature | yes (website's) | code |
| App lock (fingerprint / PIN) | yes, and it locks the whole app; also in the menu | code; needs a real phone |
| Stays signed in | yes (the one sign-in) | code |
| Offline start page | simpler: "You're offline" with Try again | test phone |
