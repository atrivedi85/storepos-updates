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
- **Ledger Desk invite email, December 1.** Deployed invite email setup and retry in `2dac96f`. Retry reuses the invite link. The owner confirmed the invite arrived.
- **Local AI, December 1.** Deployed the backend and owner-only AI PC connector in `992401d`. The relay wake-up fix in `35d9abb` keeps the connector ready after idle. Tested extraction and cleanup with a generated invoice and the installed local vision model. Standard OCR runs on the device.
- **PdfStudio 1.2.6, December 2.** Shipped AI scan tools in the Windows installer and redeployed the shared web editor from `9c9a39c8`. The [Windows publish](https://github.com/atrivedi85/storepos-updates/actions/runs/46871621758) and [web deploy](https://github.com/atrivedi85/storepos-updates/actions/runs/46871621963) completed. The Windows update feed, installer checksum, and blockmap were verified. The owner confirmed it worked.
- **Pending.** The color and layout refresh is on this review branch. Google Play production is the selected track, and a Play rollout still needs verification separately from the shared web editor deployment.

## December 2, 2026 - editor design refresh

Codex prepared the shared editor refresh on codex/pdfstudio-visual-refresh. The toolbar highlights AI scan tools in violet, Recognize text in cyan, and Scan in green. The editor also has updated tabs, page thumbnails, the welcome screen, and keyboard focus styles. The phone editor keeps the three featured tools visible at 320 px.

TypeScript and the build passed. Browser and Windows Electron regressions covered zoom, undo, OCR, image editing, and the camera outline. The AI scan tools test used a fixture for extraction and cleanup in desktop and Android layouts. The design is staged on the feature branch for review.
