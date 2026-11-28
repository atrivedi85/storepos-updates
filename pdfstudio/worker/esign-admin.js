// Owner-only settings for "Send for signature": the Gmail address + app password used to send email, and the branding
// (organization name, logo, colour) shown on signing pages and in emails. Only the PdfStudio administrator (the Ledger Desk owner) may change them.
import { realEmail } from './esign-core.js';
import { encryptSecret, getSetting, putSetting, delSetting, sendMail, smtpSend, loadMailConfig, loadBrand, cleanColor, testEmail, unb64 } from './esign-mail.js';
import { sealSummary } from './esign-seal.js';

const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
const fail = (status, error) => json({ error }, status);
const MAX_LOGO = 250 * 1024;   // data URL length
const LOGO_RE = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;

export async function settingsView(env, origin, isOwner) {
  const smtp = await getSetting(env, 'smtp');
  const brand = await getSetting(env, 'brand');
  const view = { isOwner, emailReady: !!smtp?.passEnc };
  if (!isOwner) return view;
  view.email = smtp ? { user: smtp.user, host: smtp.host, port: smtp.port, hasPassword: !!smtp.passEnc, savedAt: smtp.savedAt || 0, lastTest: smtp.lastTest || null } : { user: '', host: '', port: 465, hasPassword: false };
  view.brand = { orgName: brand?.orgName || '', color: cleanColor(brand?.color), hasLogo: !!brand?.logo, logoUrl: brand?.logo ? `${origin}/pdfstudio/api/esign/brand/logo?v=${brand.logoV || 1}` : '' };
  try { view.seal = await sealSummary(env); } catch { view.seal = { ready: false }; }
  view.secretOk = !!(env.ESIGN_SECRET || env.SESSION_SECRET);
  view.secretFrom = env.ESIGN_SECRET ? 'ESIGN_SECRET' : 'SESSION_SECRET';
  return view;
}

// route: 'esign/settings' | 'esign/settings/email' | 'esign/settings/test' | 'esign/settings/brand'
export async function handleSettings(request, env, me, route, origin) {
  const method = request.method;
  const owner = me.role === 'admin';
  if (route === 'esign/settings' && method === 'GET') return json(await settingsView(env, origin, owner));
  if (!owner) return fail(403, 'Only the owner can change these settings.');
  let b = {};
  if (method !== 'GET' && method !== 'DELETE') { try { b = await request.json(); } catch { return fail(400, 'Bad request.'); } }

  if (route === 'esign/settings/email' && method === 'DELETE') { await delSetting(env, 'smtp'); return json(await settingsView(env, origin, true)); }
  if (route === 'esign/settings/email' && (method === 'PUT' || method === 'POST')) {
    const user = String(b.email || '').trim().toLowerCase();
    if (!realEmail(user)) return fail(400, 'Type the full Gmail address, like you@gmail.com.');
    const gmail = /@(gmail|googlemail)\.com$/i.test(user);
    const host = String(b.host || (gmail ? 'smtp.gmail.com' : '')).trim();
    const port = Number(b.port || 465);
    if (!host || !/^[A-Za-z0-9.-]{3,100}$/.test(host)) return fail(400, "For an address that isn't Gmail, also type its outgoing (SMTP) server, for example smtp.office365.com.");
    if (port !== 465 && port !== 587) return fail(400, 'The port must be 465 or 587.');
    const old = await getSetting(env, 'smtp');
    const typed = String(b.password || '').replace(/\s+/g, '');   // Google shows the app password in groups of four letters
    let passEnc = old && old.user === user && old.passEnc ? old.passEnc : '';
    if (typed) {
      try { passEnc = await encryptSecret(env, typed); } catch (e) { return fail(500, e.message); }
    }
    if (!passEnc) return fail(400, 'Type the app password.');
    await putSetting(env, 'smtp', { user, host, port, from: user, passEnc, savedAt: Date.now(), lastTest: null });
    return json(await settingsView(env, origin, true));
  }
  if (route === 'esign/settings/test' && method === 'POST') {
    const cfg = await loadMailConfig(env).catch(() => null);
    if (!cfg) return fail(400, 'Save the Gmail address and app password first.');
    const to = String(b.to || cfg.user).trim().toLowerCase();
    if (!realEmail(to)) return fail(400, 'That email address does not look right.');
    const brand = await loadBrand(env, origin);
    const t = testEmail({ brand });
    const r = await sendMail(env, { to, brand, ...t });
    const old = await getSetting(env, 'smtp');
    if (old) await putSetting(env, 'smtp', { ...old, lastTest: { at: Date.now(), ok: r.ok, to, error: r.error || '' } });
    return r.ok ? json({ ok: true, to }) : fail(502, `The test email was not sent: ${r.error}`);
  }
  if (route === 'esign/settings/brand' && (method === 'PUT' || method === 'POST')) {
    const old = (await getSetting(env, 'brand')) || {};
    const next = { orgName: String(b.orgName ?? old.orgName ?? '').trim().slice(0, 80), color: cleanColor(b.color ?? old.color), logo: old.logo || '', logoV: old.logoV || 0 };
    if (b.logo === null || b.removeLogo === true) { next.logo = ''; next.logoV = (old.logoV || 0) + 1; }
    else if (typeof b.logo === 'string' && b.logo) {
      if (!LOGO_RE.test(b.logo) || b.logo.length > MAX_LOGO) return fail(400, 'The logo must be a PNG, JPG or WEBP picture under about 180 KB.');
      next.logo = b.logo; next.logoV = (old.logoV || 0) + 1;
    }
    await putSetting(env, 'brand', next);
    return json(await settingsView(env, origin, true));
  }
  return fail(404, 'Not found.');
}

// GET esign/brand/logo  (public: emails show it)
export async function logoResponse(env) {
  const b = await getSetting(env, 'brand');
  if (!b?.logo) return new Response('Not found', { status: 404 });
  const type = /^data:(image\/[a-z]+);/.exec(b.logo)[1];
  return new Response(unb64(b.logo.slice(b.logo.indexOf(',') + 1)), { headers: { 'content-type': type, 'cache-control': 'public, max-age=3600', 'x-content-type-options': 'nosniff' } });
}
export { smtpSend };
