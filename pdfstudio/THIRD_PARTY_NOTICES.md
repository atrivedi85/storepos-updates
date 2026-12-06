# Third-party notices

## Tesseract OCR

PdfStudio bundles the Tesseract.js browser worker, Tesseract.js Core, and the English language model from `@tesseract.js-data/eng`. They run on the device. The bundled runtime license files are in the app’s `ocr/` directory.

- [Tesseract.js](https://github.com/naptha/tesseract.js) and [Tesseract.js Core](https://github.com/naptha/tesseract.js-core), Apache License 2.0.
- [Tesseract English model](https://github.com/naptha/tessdata), derived from the Tesseract project’s language data.

## SignuDoc

Ideas and feature list for the e-signature upgrade (signing order, field types, templates, reminders, audit trail, verification page)
were taken from SignuDoc, https://github.com/NYLLON-SOFTWARE/signudoc. No name or branding is used.

SignuDoc (c) 2026 Nyllon Software, MIT License.

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files
(the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge,
publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so,
subject to the following conditions: The above copyright notice and this permission notice shall be included in all copies or
substantial portions of the Software. THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND.

## qpdf (password-protected PDFs)

Opening, unlocking and password-protecting PDFs uses qpdf compiled to WebAssembly (`@neslinesli93/qpdf-wasm`, ISC License). It runs on the device and is only loaded when a password is involved. The files are in the app's `qpdf/` folder.

- [qpdf](https://github.com/qpdf/qpdf), Copyright (c) Jay Berkenbilt, Apache License 2.0.
