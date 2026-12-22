// Removes everything PdfStudio keeps for a person: cloud files, documents they sent for signature (with signers, stored PDFs and
// history), templates, saved signatures, contacts and sender profile, sessions and the user record.
// Used by the admin's "delete user" (api.js) and when a Trivedi account is deleted (cloud/src/account-delete.js).
// The website's own "Send for signature" e-mail settings (table esign_settings) belong to the site owner, whose login cannot be
// deleted; no other person can save any, so there are none to remove per person.
// Anything that fails throws, so the account server keeps asking until it has really been done.
import { purgeUserFiles } from './files.js';
import { ledgerCall } from './ledger.js';

const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
const noTable = (e) => /no such table/i.test(String(e?.message || e));   // e-signature tables are made on first use
const run = async (env, sql, ...a) => { try { await env.DB.prepare(sql).bind(...a).run(); } catch (e) { if (!noTable(e)) throw e; } };
const list = async (env, sql, ...a) => { try { return (await env.DB.prepare(sql).bind(...a).all()).results || []; } catch (e) { if (noTable(e)) return []; throw e; } };

async function purgeUserEsign(env, uid) {
  for (const r of await list(env, 'SELECT id FROM esign_requests WHERE owner_id = ?', uid)) {
    let cursor;
    do {
      const page = await env.FILES.list({ prefix: `esign/${r.id}/`, cursor });
      const keys = page.objects.map((o) => o.key);
      if (keys.length) await env.FILES.delete(keys);
      cursor = page.truncated ? page.cursor : undefined;
    } while (cursor);
    await run(env, 'DELETE FROM esign_events WHERE request_id = ?', r.id);
    await run(env, 'DELETE FROM esign_copies WHERE request_id = ?', r.id);
    await run(env, 'DELETE FROM esign_otps WHERE signer_id IN (SELECT id FROM esign_signers WHERE request_id = ?)', r.id);
    await run(env, 'DELETE FROM esign_tries WHERE signer_id IN (SELECT id FROM esign_signers WHERE request_id = ?)', r.id);
    await run(env, 'DELETE FROM esign_signers WHERE request_id = ?', r.id);
    await run(env, 'DELETE FROM esign_requests WHERE id = ?', r.id);
  }
  for (const t of await list(env, 'SELECT id FROM esign_templates WHERE owner_id = ?', uid)) await env.FILES.delete([`esign/tpl/${t.id}.pdf`, `esign/tpl/${t.id}.jpg`]);
  for (const table of ['esign_templates', 'esign_signatures', 'esign_contacts', 'esign_profile']) await run(env, `DELETE FROM ${table} WHERE owner_id = ?`, uid);
}

export async function purgeUser(env, uid) {
  const u = await env.DB.prepare('SELECT username, email FROM users WHERE id = ?').bind(uid).first();
  await purgeUserFiles(env, uid);
  await purgeUserEsign(env, uid);
  await run(env, 'DELETE FROM sessions WHERE user_id = ?', uid);
  await run(env, 'DELETE FROM invites WHERE user_id = ? OR created_by = ? OR email = ?', uid, uid, u ? u.email : '');
  if (u) await run(env, 'DELETE FROM attempts WHERE key = ?', 'u:' + u.username);
  await run(env, 'DELETE FROM users WHERE id = ?', uid);
}

// POST /pdfstudio/api/internal/purge-user { ticket }. The route is public, so nothing is believed from the caller: the account
// server is asked which user names the ticket stands for.
export async function purgeByTicket(env, body) {
  const r = await ledgerCall(env, '/api/internal/purge-check', { method: 'POST', body: { ticket: String(body?.ticket || '') } });
  if (r.status !== 200 || !Array.isArray(r.data?.usernames)) return json({ error: 'Not a deletion request.' }, r.status === 403 ? 403 : 502);
  try {
    let users = 0;
    for (const name of r.data.usernames) {
      const u = await env.DB.prepare('SELECT id FROM users WHERE username = ?').bind(String(name).toLowerCase()).first();
      if (u) { await purgeUser(env, u.id); users++; }
    }
    return json({ purged: true, users });
  } catch (e) { return json({ error: 'PdfStudio could not remove everything yet.' }, 500); }
}
