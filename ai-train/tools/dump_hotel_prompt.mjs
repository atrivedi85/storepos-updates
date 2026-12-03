// Writes ai-train/hotel_prompt.json: the exact words "Ask Hotel Desk" sends to the AI PC (cloud/src/hotel-assist.js), the report list per kind of login,
// the everyday-word list used to keep names out (cloud/src/hotel-train.js) and the ID-reading hints (cloud/src/hotel-ai-hints.js).
// ai-train/make_data.py builds its training questions from this file, so the AI is trained on exactly what the website really sends.
//   node --import ./cloud/test/hooks.mjs ai-train/tools/dump_hotel_prompt.mjs           (rewrite the file)
//   node --import ./cloud/test/hooks.mjs ai-train/tools/dump_hotel_prompt.mjs --check   (fail if the file is out of date)
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url)), root = path.resolve(here, '../..'), file = path.join(root, 'ai-train', 'hotel_prompt.json');
const A = await import(path.join(root, 'cloud/src/hotel-assist.js')), R = await import(path.join(root, 'cloud/src/hotel-reports.js')), T = await import(path.join(root, 'cloud/src/hotel-train.js')), H = await import(path.join(root, 'cloud/src/hotel-ai-hints.js'));
const takes = x => (x.opts || []).some(o => o.k === 'from' && (x.opts || []).some(p => p.k === 'to')) ? 'dates' : (x.opts || []).some(o => o.k === 'from') ? 'day' : 'none';   // same rule as allowedReports() in hotel-assist.js
const roles = { desk: 'desk', night: 'night', boss: 'manager' }, out = { tools: {}, roles: {} };
for (const [k, t] of Object.entries(A.TOOLS)) out.tools[k] = { about: t.about, params: t.params };
for (const [kind, role] of Object.entries(roles)) {
  const p = A.promptFor({ bdate: '@TODAY@' }, { role }, '@Q@');
  out.roles[kind] = { question: p.question, context: p.context, reports: R.metaFor({ role }).filter(x => x.id !== 'compstmt' && x.id !== 'auditpack').map(x => ({ id: x.id, name: x.name, takes: takes(x) })) };
}
out.vocab = T.VOCAB; out.idHints = { general: H.GENERAL, states: H.STATES };
const text = JSON.stringify(out, null, 1) + '\n';
if (process.argv.includes('--check')) {
  const old = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  if (old !== text) { console.error('ai-train/hotel_prompt.json is out of date. Run: node --import ./cloud/test/hooks.mjs ai-train/tools/dump_hotel_prompt.mjs'); process.exit(1); }
  console.log('hotel_prompt.json is up to date');
} else { fs.writeFileSync(file, text); console.log('wrote', file, text.length, 'bytes'); }
