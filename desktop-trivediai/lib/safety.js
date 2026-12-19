'use strict';
// Safety rules. These run inside the app, so they hold even if the AI on the server makes a mistake.

// Fields the AI must never type into (passwords, one-time codes, card and bank numbers).
const tok = x => '(?:^|[^a-z])(?:' + x + ')(?:$|[^a-z])';
const SENSITIVE_SOURCE = [
  tok('pass(?:word|code|phrase|wd)?|pw|otp|pin|cvv|cvc|cvn|ssn|2fa'),
  'one[ _-]?time', 'verification[ _-]?code', 'security[ _-]?code', 'authenticat\\w*[ _-]?code', 'sms[ _-]?code',
  'two[ _-]?factor', 'card[ _-]?(?:number|num|no)\\b', 'credit[ _-]?card', 'cc[ _-]?(?:num|number|csc|cvc|exp)',
  'account[ _-]?(?:number|num|no)\\b', 'routing', 'social[ _-]?security',
].join('|');
const SENSITIVE_RE = new RegExp(SENSITIVE_SOURCE, 'i');

// Clicks that need a Yes from the person first (the owner's list).
const RISKY_RE = /save|submit|send|delete|remove|publish|buy|pay|purchase|order|confirm|apply|restart|reboot|reset|block|disable|uninstall|sign out|log out|install|upgrade|update|create|add/i;

function isSensitiveField(meta) {
  if (!meta) return false;
  if (String(meta.type || '').toLowerCase() === 'password') return true;
  return [meta.name, meta.id, meta.label, meta.placeholder, meta.autocomplete].some(v => v && SENSITIVE_RE.test(String(v)));
}
function isRiskyClick(meta) {
  if (!meta) return false;
  if (String(meta.type || '').toLowerCase() === 'submit') return true;
  return !!(meta.label && RISKY_RE.test(String(meta.label)));
}
// Only web addresses are allowed (no file:, javascript:, data:).
function safeUrl(u) {
  try { const x = new URL(String(u)); return x.protocol === 'http:' || x.protocol === 'https:' ? x.href : null; } catch (e) { return null; }
}
module.exports = { SENSITIVE_SOURCE, SENSITIVE_RE, RISKY_RE, isSensitiveField, isRiskyClick, safeUrl };
