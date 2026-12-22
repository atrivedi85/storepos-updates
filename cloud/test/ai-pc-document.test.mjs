// The AI PC's receipt / bill job (ledger/ai-pc/ledger-desk-ai.js /api/ai/document), with a fake Ollama.
// Run:  node --import ./cloud/test/hooks.mjs --test cloud/test/ai-pc-document.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);

test('the bill job asks for the due date and returns only real dates', async t => {
  let asked = null, answer = {};
  const ollama = http.createServer((req, res) => { let b = ''; req.on('data', c => b += c); req.on('end', () => { asked = JSON.parse(b); res.end(JSON.stringify({ message: { content: JSON.stringify(answer) } })); }); });
  await new Promise(r => ollama.listen(0, '127.0.0.1', r));
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ldai-doc-'));
  fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify({ ollama: 'http://127.0.0.1:' + ollama.address().port }));
  process.env.LDAI_HOME = home;
  t.after(() => { ollama.close(); delete process.env.LDAI_HOME; });
  const AI = require('../../ledger/ai-pc/ledger-desk-ai.js');
  const job = AI.JOBS['/api/ai/document'];
  answer = { kind: 'bill', vendor: 'Sample Linen Service', date: '2026-12-01', dueDate: '2026-12-31', total: 62, tax: 0, number: 'INV-7', memo: '', payer: '', items: [], category: 'Utilities' };
  const out = await job({ image: 'data:image/jpeg;base64,AAAA', categories: ['Utilities'] });
  assert.equal(out.dueDate, '2026-12-31');
  assert.ok(asked.format.required.includes('dueDate') && asked.messages[0].content.includes('dueDate'));
  answer.dueDate = 'on receipt';
  assert.equal((await job({ image: 'AAAA', categories: [] })).dueDate, '');
});
