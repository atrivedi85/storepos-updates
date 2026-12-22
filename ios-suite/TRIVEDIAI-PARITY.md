# TrivediAI: the separate Android app (1.0.0 to 1.0.8) compared with "Trivedi" for iPhone / iPad

In the iOS app TrivediAI is the website's own screen (trivedipos.com/ai) inside the app, plus a few things the app adds.

"How checked": **test** = automated test on an iPhone simulator with made-up pages (`Tests/`); **code** = read in this app's code and the
website's code only. **Nothing has been tried signed in, on a real iPhone, with the live Mac. Do that before retiring the separate app.**

| Feature | In the iOS app | How checked |
| --- | --- | --- |
| Sign in through the website page, two-step, Trust this device; once for all three | yes | code (real sign-in page seen in a simulator screenshot; nobody signed in) |
| Account without TrivediAI | yes: greyed card "Not turned on for your account" | test, screenshot |
| Chat, streaming answers, Stop, model picker | yes | code (same website) |
| "Mac: Busy / Ready" gauge and panel (also a line on Home) | yes | test (words), code |
| Modes: Chat, Ad, Document | yes | code |
| Modes: Browser, Computer, Files, Code-on-this-PC | no (Windows desktop only; not in the Android app either) | code |
| TrivediAI Code (owner): projects, photos, voice, steps, diffs, Make it live | yes, the /ai/code page | code |
| Pictures and videos from chat, shapes, lengths, Change this, Try again, Cancel | yes | code |
| Ads: plan review, voices, own recording, Brand kit | yes with a note: the Brand kit button is in Ad mode | code |
| Picture / video downloads | yes: saved in Files > Trivedi, then Open or Share (Share has Save Image / Save Video) | test (files made in the page), code (server files) |
| Documents: Word, Excel, PowerPoint, PDF, preview, Open, Share | yes with a note: Download, then Open / Share on the "Saved" bar | code |
| File cards: Print / Save as PDF, Word, Excel, CSV, change words in a PDF | yes with a note: printing goes through AirPrint | test (downloads), code (printing) |
| Web pages: Open page, Share, Save, Ask for a change | yes with a note: opens in a Preview sheet; Done closes it, type the change in the box | code |
| Folded code, "Show code in answers", Copy, Download, Share; Listen skips code | yes with a note: share a code block by downloading it first | code |
| Charts, Share as PNG, Copy CSV | yes with a note: PNG downloads, then Share; CSV downloads | code |
| Attach photos, files, video, voice recording | yes (iPhone's own picker) | code |
| Take a photo | yes (opens the camera) | code; needs a real iPhone |
| Voice typing: English, Gujarati, Hindi | yes with a note: the web view's own speech typing (Apple's); Gujarati depends on what Apple's speech service supports | test (it exists); speaking needs a real iPhone |
| Listen (read aloud) | yes (the iPhone's voice) | test (it exists); hearing needs a real iPhone |
| Copy, Share, Ask again under an answer | yes (the website's own icons) | code; needs a signed-in check |
| "Ask TrivediAI" shortcut on Home | yes (opens a new chat with the box ready) | screenshot with a made-up page; needs a signed-in check |
| Report an answer | yes (More > Report this answer, sent to the owner) | code; needs a signed-in check |
| Copy your own message | yes (press and hold, select) | code |
| Fix spelling as I type, Did you mean | yes (website's) | code |
| Chat history, delete, Move to project (buttons always visible) | yes | code; needs a signed-in check |
| Search chats | yes (the website's own search) | code; needs a signed-in check |
| Projects with notes, Scheduled tasks, Memory, Your apps switches and source chips | yes | code |
| Saved chats across devices | yes | code |
| Files handed over from other apps (PDF, picture, Word, Excel, PowerPoint, CSV, text file; 25 MB) | yes with a note: the entry is named "Trivedi"; it asks PdfStudio or TrivediAI when both fit | test (hand-over to a made-up page); not tried from another app |
| Sharing selected **text**, a web link, or several photos at once from another app's Share button | **missing (later)**: needs a Share Extension, a second App ID and a shared App Group, which would block signing until they are registered | code |
| **Notice when a picture, video, ad or document is ready** | **not included yet**: a dependable iPhone notice needs an Apple push key and server work (the Android app checks every 15 minutes, which iOS does not allow reliably) | - |
| Notice for scheduled-task answers | no (same as Android: a dot in the list) | code |
| App lock | yes (Face ID / Touch ID / passcode, whole app) | code; needs a real iPhone |
| Widgets, shortcuts, Google sign-in, profile picker, rename chat | none, as in the Android app | code |

## PdfStudio, compared with ios-pdfstudio

Save to Files, share, print, scanner (camera), "Open in" for PDFs and pictures, app lock and stays-signed-in are all here (code; the save call and
the file hand-over are tested). Offline: a plain "You're offline" screen with Try again. PdfStudio's own start page without a connection is not copied.
