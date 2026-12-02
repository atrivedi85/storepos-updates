# PdfStudio AI scan tools

The owner approved Windows 1.2.6 on December 2, 2026. The desktop update adds the AI scan tools already available on the web.

Use **AI scan tools** to extract visible fields from the current page or preview a cleaned PDF copy. The camera scanner can also suggest a cleanup filter before adding a page. Review extracted values and preview the filter. The cleaned copy leaves the source document intact.

The Trivedi owner can send one page through the website to the AI PC for analysis. Regular OCR remains available on the device. The web backend and AI PC connector are deployed. The running connector reconnected and reported its vision model ready. The relay preserves readiness when it wakes from idle.

Tested the relay with a generated invoice and the installed Ollama vision model. Chrome and Android layout tests covered extraction and opening a cleaned copy. All 13 account regression tests passed.

For Android, the owner selected Google Play production. The Play release is a separate step. Verify the signed bundle and the app's production entry in Play Console before releasing. The Android app loads the shared web editor, so coordinate the website and AI PC updates with the Play release.

## December 2, 2026 - editor design refresh

Codex prepared the shared editor refresh on codex/pdfstudio-visual-refresh. The toolbar highlights AI scan tools in violet, Recognize text in cyan, and Scan in green. The editor also has updated tabs, page thumbnails, the welcome screen, and keyboard focus styles. The phone editor keeps the three featured tools visible at 320 px.

TypeScript and the build passed. Browser and Windows Electron regressions covered zoom, undo, OCR, image editing, and the camera outline. The AI scan tools test used a fixture for extraction and cleanup in desktop and Android layouts. The design is staged on the feature branch for review.
