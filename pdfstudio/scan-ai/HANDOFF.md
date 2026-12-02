# PdfStudio AI scan tools

The owner approved Windows 1.2.6 on December 2, 2026. The desktop update adds the AI scan tools already available on the web.

Use **AI scan tools** to extract visible fields from the current page or preview a cleaned PDF copy. The camera scanner can also suggest a cleanup filter before adding a page. Review extracted values and preview the filter. The cleaned copy leaves the source document intact.

The Trivedi owner can send one page through the website to the AI PC for analysis. Regular OCR remains available on the device. The web backend and AI PC connector are deployed. The running connector reconnected and reported its vision model ready. The relay preserves readiness when it wakes from idle.

Tested the relay with a generated invoice and the installed Ollama vision model. Chrome and Android layout tests covered extraction and opening a cleaned copy. All 13 account regression tests passed.

For Android, the owner selected Google Play production. The Play release is a separate step. Verify the signed bundle and the app's production entry in Play Console before releasing. The Android app loads the shared web editor, so coordinate the website and AI PC updates with the Play release.
