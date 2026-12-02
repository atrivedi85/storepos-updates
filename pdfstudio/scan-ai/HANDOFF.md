# PdfStudio AI scan tools

The owner approved Windows 1.2.6 on December 2, 2026. The desktop update adds the AI scan tools already available on the web.

Use **AI scan tools** to extract visible fields from the current page or preview a cleaned PDF copy. The camera scanner can also suggest a cleanup filter before adding a page. Review extracted values and preview the filter. The cleaned copy leaves the source document intact.

The Trivedi owner can send one page through the website to the AI PC for analysis. Regular OCR remains available on the device. The web backend and AI PC connector are deployed. The running connector reconnected and reported its vision model ready. The relay preserves readiness when it wakes from idle.

Tested the relay with a generated invoice and the installed Ollama vision model. Chrome and Android layout tests covered extraction and opening a cleaned copy. All 13 account regression tests passed.

For Android, the owner selected Google Play production. The Play release is a separate step. Verify the signed bundle and the app's production entry in Play Console before releasing. The Android app loads the shared web editor, so coordinate the website and AI PC updates with the Play release.

## December 1–2, 2026 update log

- **PdfStudio 1.2.3, December 1.** Added pinch zoom on phones, Ctrl+wheel zoom on desktop, and keyboard shortcuts for zoom, undo, redo, and page navigation. The Windows auto-update was published in commit history at `217b4ba`.
- **PdfStudio 1.2.4, December 1.** Added the Trivedi password recovery link and right-click actions for selected text and images, including copy, cut, paste, and moving pasted images. The web editor was released, and Windows auto-update was recorded in `1c24dc6`.
- **PdfStudio 1.2.5, December 1.** Added editing for images already embedded in PDFs, on-device English OCR with selectable and copyable text, and a live blue camera outline that follows the document as it moves. The changes were merged in `a1b0158`. The Android shell loads the shared web editor. Windows has its own publishing workflow.
- **Ledger Desk, December 1.** Deployed invite email setup and retry in `2dac96f`. Retry reuses the invite link. The simulated mail test and all 13 account tests passed, and the owner confirmed receipt of a live invite. The NAS copy was also synced with the invite fix. Earlier changes carried forward include balanced manual journals with optional store assignment and dated reversals (live November 29) and confirmed owner-only company deletion under Company & Backup (live November 30).
- **NAS master sync, December 1.** Synced the released Ledger Desk company-deletion files while preserving newer local edits. The approved wider sync covered ten older tracked files and three missing files. PNGs and newer Claude changes were left alone. That sync copied existing GitHub files for Hotel Desk, the shared site and IPTV, and the Store POS update artifact.
- **Windows publishing, December 1.** Commit `ffad6ac` added automatic publishing when the PdfStudio version changes on main and is newer than the live version. The manual workflow remains available for retries.
- **Local AI, December 1.** Deployed the backend and owner-only AI PC connector in `992401d`. The relay wake-up fix in `35d9abb` keeps the connector ready after idle. Tested extraction and cleanup with a generated invoice and the installed local vision model. Standard OCR runs on the device.
- **PdfStudio 1.2.6, December 2.** Shipped AI scan tools in the Windows installer and redeployed the shared web editor from `9c9a39c8`. The [Windows publish](https://github.com/atrivedi85/storepos-updates/actions/runs/46871621758) and [web deploy](https://github.com/atrivedi85/storepos-updates/actions/runs/46871621963) completed. The Windows update feed, installer checksum, and blockmap were verified. The owner confirmed it worked.
- **PdfStudio Android distribution.** The owner selected Google Play production. Work on authenticated uploads is on [codex/pdfstudio-play-publishing](https://github.com/atrivedi85/storepos-updates/tree/codex/pdfstudio-play-publishing) at `af329f3`, with signed bundle provenance, signature, and version checks. Verify the production rollout in Play Console separately from the shared web editor deployment.
- **MD’s IPTV, December 1 (Claude).** Released 8.1 on the website and update feed. The owner tested it. Android targets SDK 36 and favorites survive reinstall through Android backup or Save/Load. The separate Play build removes the website self-updater and install permission.
- **MD’s IPTV demo and Play setup, December 1 (Claude).** Added the public sample playlist in Store POS’s website repo (`0d61e23`). The signed 8.2 demo is on the IPTV test page and [PR #4](https://github.com/atrivedi85/mds-iptv/pull/4) is open. The Play listing, app signing, and most declarations were set up. Still pending in the [IPTV handoff](https://github.com/atrivedi85/mds-iptv/blob/main/HANDOFF.md) are the owner’s 8.2 test, content rating, data safety, and the first closed test.
- **Pending design release.** The PdfStudio color and layout refresh remains on this review branch.

## December 2, 2026 - editor design refresh

Codex prepared the shared editor refresh on codex/pdfstudio-visual-refresh. The toolbar highlights AI scan tools in violet, Recognize text in cyan, and Scan in green. The editor also has updated tabs, page thumbnails, the welcome screen, and keyboard focus styles. The phone editor keeps the three featured tools visible at 320 px.

TypeScript and the build passed. Browser and Windows Electron regressions covered zoom, undo, OCR, image editing, and the camera outline. The AI scan tools test used a fixture for extraction and cleanup in desktop and Android layouts. The design is staged on the feature branch for review.
