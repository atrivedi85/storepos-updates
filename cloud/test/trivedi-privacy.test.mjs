// Run:  node --import ./cloud/test/hooks.mjs --test cloud/test/trivedi-privacy.test.mjs
// The one privacy page of the Trivedi app (Ledger Desk + PdfStudio + TrivediAI) and the delete-account page it points to:
// both are served and say the things Google and Apple look for. Keep these statements true when the code changes.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { start } from './harness.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
let h;
before(async () => {
  const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');   // pages are copied into cloud/public by build-public.sh (CI runs tests before building)
  if (!fs.existsSync(path.join(repo, 'cloud/public/trivedi-privacy.html'))) execSync('bash cloud/build-public.sh', { cwd: repo, stdio: 'ignore' });
  h = await start();
});
after(() => h.close());
const page = async p => { const r = await fetch(h.url + p); assert.equal(r.status, 200, p); return r.text(); };

test('the Trivedi app privacy page is served and says what the app needs', async () => {
  const t = await page('/trivedi-privacy');
  for (const want of [/Trivedi App Privacy Policy/, /Indo American LLC/, /IP address/, /copy of your unlocking key/, /technically be able to/, /our own AI computer/,
    /certificate page/, /DuckDuckGo/, /memory/, /scheduled tasks/, /Camera/, /Microphone/, /no ads/, /do not sell/, /HTTPS/, /under 13/, /href="\/delete-account"/, /atrivedi2508@gmail\.com/]) assert.match(t, want, String(want));
});
test('the delete-account page covers Ledger Desk books, PdfStudio files and TrivediAI chats and memory', async () => {
  const t = await page('/delete-account');
  for (const want of [/Ledger Desk:/, /PdfStudio:<\/b> your cloud files/, /saved chats, projects, memory/, /href="\/trivedi-privacy"/, /Store POS Back Office/, /atrivedi2508@gmail\.com/]) assert.match(t, want, String(want));
});
