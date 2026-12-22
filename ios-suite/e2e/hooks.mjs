// Lets Node run the PdfStudio Worker as Cloudflare would: text files imported as text, and the sockets module stubbed.
import { register, registerHooks } from 'node:module';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

registerHooks({
  resolve(spec, context, next) {
    if (spec === 'cloudflare:sockets') return { url: 'data:text/javascript,export function connect(){throw new Error("no mail in tests")}', shortCircuit: true };
    return next(spec, context);
  },
  load(url, context, next) {
    if (/pdfstudio\/worker\/.*\.(html|txt)$/.test(url)) return { format: 'module', source: 'export default ' + JSON.stringify(fs.readFileSync(fileURLToPath(url), 'utf8')), shortCircuit: true };
    return next(url, context);
  },
});
