'use strict';
/*
 * PAX POSLink driver (plain JavaScript, no libraries): the one place that knows how to talk to a PAX BroadPOS terminal over TCP.
 * Used by the Hotel Desk Card Helper (hotel-cardhelper/) on the front-desk PC. The Android app has the same logic written in Java
 * (android-hotel/.../PaxLink.java). Store POS has its own older copy (source/app/terminal.js on branch card-terminal);
 * the two should be unified later (Store POS would then require this file).
 *
 * The PAX spec document is licensed and is never copied into this repo: only code that we wrote ourselves.
 * Safety rules, same as Store POS:
 *   - A request that moves money is NEVER sent twice. The only repeat is when the terminal answers NAK (it did not start anything).
 *   - No ACK / no answer / dropped link: send Cancel (A14) on a fresh connection, then look the payment up by its ECR reference (R02) up to 3 times.
 *     Still nothing: the result is "unknown" and the desk must look at the terminal. Nothing is posted for "unknown".
 *   - Card numbers, track data and PINs never leave this file: toHotelResult() keeps only the fields listed there.
 */
const net = require('net');

const STX = 0x02, ETX = 0x03;

/* ---------- helpers ---------- */
const sleep = (ms, sig) => new Promise(res => { const t = setTimeout(res, ms); if (sig) sig.wake = () => { clearTimeout(t); res(); }; });
const str = v => (v === undefined || v === null) ? '' : String(v);
const toCents = v => { const s = str(v).trim(); if (!/^-?\d+$/.test(s)) return 0; return parseInt(s, 10); };
const last4Of = v => { const d = str(v).replace(/\D/g, ''); return d.length >= 4 ? d.slice(-4) : ''; };

/** Copy of a response with every card-number-like field cut down to its last 4 digits. */
function safeRaw(obj) {
  const out = {};
  for (const [k, v] of Object.entries(obj || {})) {
    if (/PAN|CARD_?NO|CARD_?NUM|TRACK|ACCOUNT_?NO/i.test(k) && typeof v === 'string' && v) { const l4 = last4Of(v); out[k] = l4 ? '**** ' + l4 : ''; }
    else out[k] = v;
  }
  return out;
}

function emptyResult() {
  return { ok: false, partial: false, approvedCents: 0, surchargeCents: 0, totalCents: 0, cashbackCents: 0, authCode: '', last4: '', brand: '', entry: '',
    rrn: '', txnId: '', tranNo: '', batchNo: '', stan: '', aid: '', tvr: '', tsi: '', ebtBalanceCents: null, message: '', errorCode: '', raw: null };
}
const failure = (message, extra) => Object.assign(emptyResult(), { message }, extra || {});

const FS = '\x1c', US = '\x1f';            // spec 3.2 Control Characters: FS separates fields, US separates sub-fields
const ACK = 0x06, NAK = 0x15, EOT = 0x04;

/** LRC = XOR of every byte after STX up to and including ETX (spec 3.2). */
const paxLrc = buf => { let r = 0; for (const b of buf) r ^= b; return r; };
/** Build a request frame from a list of fields: STX + fields joined by FS + ETX + LRC. */
const paxFrame = fields => { const body = Buffer.from(fields.join(FS) + '\x03', 'latin1'); return Buffer.concat([Buffer.from([STX]), body, Buffer.from([paxLrc(body)])]); };
/** Reference sent as ECR reference number / invoice number: letters, digits, . _ - only, at most 16 (spec 6.1). */
const paxRef = r => str(r).replace(/[^A-Za-z0-9._-]/g, '').slice(0, 16);
const brandOf = { '01': 'VISA', '02': 'MASTERCARD', '03': 'AMEX', '04': 'DISCOVER', '05': 'DINERS', '07': 'JCB', '17': 'INTERAC', '18': 'UNIONPAY', '19': 'MAESTRO', '32': 'DNA' }; // spec 4.5 Card Type Definition
const entryOf = { '0': 'MANUAL', '1': 'SWIPE', '2': 'TAP', '3': 'SCAN', '4': 'CHIP', '5': 'SWIPE' };                                                        // spec 5.9.2 Entry Mode

/** Splits a byte stream into ACK / NAK / EOT bytes and checked frames. Anything else between frames is dropped. */
class PaxReader {
  constructor() { this.buf = Buffer.alloc(0); }
  push(chunk) {
    this.buf = Buffer.concat([this.buf, chunk]);
    const ev = [];
    for (;;) {
      if (!this.buf.length) break;
      const b = this.buf[0];
      if (b === ACK || b === NAK || b === EOT) { ev.push({ t: b === ACK ? 'ack' : b === NAK ? 'nak' : 'eot' }); this.buf = this.buf.subarray(1); continue; }
      if (b !== STX) { this.buf = this.buf.subarray(1); continue; }
      const e = this.buf.indexOf(ETX, 1);
      if (e < 0 || this.buf.length < e + 2) break;                       // wait for the rest (ETX and the LRC byte)
      ev.push({ t: 'frame', ok: paxLrc(this.buf.subarray(1, e + 1)) === this.buf[e + 1], data: this.buf.subarray(1, e).toString('latin1') });
      this.buf = this.buf.subarray(e + 2);
    }
    return ev;
  }
}
/** "cmd FS version FS code FS message FS rest..." -> object (the leading status field is handled by the exchange). */
function paxParseText(text) { const f = text.split(FS); return { cmd: f[0] || '', ver: f[1] || '', code: f[2] || '', msg: f[3] || '', rest: f.slice(4) }; }
/** Additional-information group: NAME=value separated by US (spec 5.9.11). */
function paxAdditional(s) { const o = {}; for (const part of str(s).split(US)) { const i = part.indexOf('='); if (i > 0) o[part.slice(0, i)] = part.slice(i + 1); } return o; }

/* Where each group sits in the response, counted after the Response Message field (spec 5.1.1.2 A01, 5.2.1.2 T01, 5.2.2.2 T03, 5.2.3.2 T05, 5.3.1.2 B01, 5.4.2.2 R03) */
const PAX_LAYOUT = {
  T01: { host: 0, type: 1, amount: 2, acct: 3, trace: 4, add: 8 },
  T03: { host: 0, type: 1, amount: 2, acct: 3, trace: 4, add: 5 },
  T05: { host: 0, type: 1, amount: 2, acct: 3, trace: 4, add: 5 },
  R03: { host: 2, edc: 3, type: 4, amount: 6, acct: 7, trace: 8, add: 12 }
};
/** What a response code (spec 6.1 Response Code) means for the register. */
function paxCodeInfo(code) {
  const c = str(code);
  if (c === '000000' || c === '000001' || c === '000003') return { ok: true };       // OK / approved offline / approved but surcharge not applied
  if (c === '000002') return { ok: true, partial: true };                           // partially approved
  if (c === '000100') return { declined: true };                                    // DECLINE (host error)
  if (c === '100001') return { timedOut: true };                                    // customer did not finish at the terminal
  if (c === '100002') return { cancelled: true };                                   // ABORTED (customer or cancel from ECR)
  if (['100007', '100009', '100101'].includes(c)) return { unknown: true };         // bad host answer / no host answer / host error: terminal sends a reversal, outcome not certain
  if (['100503', '100511', '100516', '100519', '100520', '100521'].includes(c)) return { busy: true }; // PED/service busy, downloading, reversal or advice running: nothing was done
  return {};
}
const PAX_FRIENDLY = { '100001': 'The customer did not finish on the terminal in time.', '100002': 'Cancelled on the terminal.', '100025': 'The terminal says to close the batch first (Hotel Desk, Setup, Card Terminal, Close batch).', '100011': 'The terminal says this looks like a duplicate of a card payment it already has.', '100021': 'That payment is already voided.', '100023': 'The terminal could not find that payment (already settled or voided?).', '100500': 'The customer did not accept the card surcharge.' };

/** Build the normalized result from the parsed groups of one response or one report record. */
function paxBuild(m, parts, info, ctx) {
  const out = emptyResult();
  const host = parts.host, amt = parts.amt, acct = parts.acct, tr = parts.trace, add = parts.add;
  const hostCode = str(host[0]), hostMsg = str(host[1]);
  out.ok = !!info.ok; out.partial = !!info.partial;
  out.errorCode = hostCode || str(m.code);
  out.authCode = str(host[2]);
  out.txnId = str(add.HRef || host[3]);                // host reference: kept for refunds / lookups
  out.stan = str(host[4]);
  out.batchNo = str(host[5]);
  out.rrn = str(host[10]);
  out.tranNo = str(tr[0]);                             // transaction number in the terminal: needed to void
  out.last4 = last4Of(acct[0]) || last4Of(acct[13]);   // the terminal may return the whole number: only the last 4 is kept
  out.entry = entryOf[str(acct[1])] || '';
  const baseBrand = brandOf[str(acct[6])] || str(add.APPLAB || '').replace(/\s*(CREDIT|DEBIT)\s*$/i, '').trim();
  out.brand = ctx.edc === 'ebt' ? 'EBT' : ctx.edc === 'debit' ? (baseBrand ? baseBrand + ' DEBIT' : 'DEBIT') : baseBrand;
  out.aid = str(add.AID); out.tvr = str(add.TVR); out.tsi = str(add.TSI);
  let approved = toCents(amt[0]);
  const sur = toCents(amt[12]) || toCents(amt[4]);     // surcharge / merchant fee approved by the host (else the requested one)
  const cb = toCents(amt[11]) || toCents(amt[3]);
  out.surchargeCents = sur; out.cashbackCents = cb;
  const req = ctx.requestedCents || 0;
  // If the terminal's "approved amount" already contains the surcharge or cash back, take them out so the sale amount stays what the POS asked for.
  if (req && sur && approved === req + sur) approved -= sur;
  if (req && cb && approved === req + cb) approved -= cb;
  if (out.ok && !approved && req && ctx.kind !== 'void' && ctx.kind !== 'balance') approved = req; // "OK" with no amount shown: it took what we asked
  out.approvedCents = out.ok ? approved : 0;
  out.totalCents = out.ok ? approved + sur + cb : 0;
  if (out.ok && req && approved < req) out.partial = true;
  if (ctx.kind === 'balance' || (amt[6] !== undefined && amt[6] !== '') || (amt[7] !== undefined && amt[7] !== '')) {
    const b = ctx.mode === 'ebt_cash' ? amt[6] : amt[7];  // Balance1 = EBT cash benefits, Balance2 = food stamps (spec 5.9.1)
    if (b !== undefined && b !== '') out.ebtBalanceCents = toCents(b);
  }
  // raw: no card numbers, no track data, no signature; only fields that are useful for support
  const keep = ['AID', 'TVR', 'TSI', 'ATC', 'APPLAB', 'APPPN', 'TC', 'ARC', 'CVM', 'PINSTATUSNUM', 'EDCTYPE', 'SN', 'GLOBALUID', 'SETTLEMENTDATE', 'HRef', 'PROGRAMTYPE', 'CARDBIN', 'FAILEDCOUNT', 'FAILEDTRANSNO', 'SAFFAILEDCOUNT', 'APPNAME', 'APPVERSION'];
  out.raw = { CMD: m.cmd, CODE: str(m.code), MESSAGE: str(m.msg), HOST_CODE: hostCode, HOST_MESSAGE: hostMsg };
  for (const k of keep) if (add[k] !== undefined) out.raw[k] = add[k];
  if (acct[0]) out.raw.MASKED_PAN = '**** ' + out.last4;
  if (amt[1]) out.raw.AMOUNT_DUE = str(amt[1]);
  if (info.partial || out.partial) out.raw.PARTIAL = '1';
  out.raw = safeRaw(out.raw);
  const friendly = PAX_FRIENDLY[str(m.code)];
  if (out.ok) out.message = str(m.code) === '000003' ? 'Approved (the terminal did not add the surcharge)' : out.partial ? 'Partially approved' : 'Approved';
  else if (info.declined) out.message = hostMsg || str(m.msg) || 'Declined';
  else out.message = friendly || str(m.msg) || hostMsg || ('Terminal answered ' + str(m.code));
  if (info.cancelled) out.cancelled = true;
  if (info.declined) out.declined = true;
  if (info.busy) { out.busy = true; out.message = `The terminal is busy (${str(m.msg) || m.code}). Wait a moment and try again.`; }
  if (info.unknown) { out.unknown = true; out.message = `The terminal reported "${str(m.msg) || m.code}". The card may or may not have been charged. Look at the terminal screen or its receipt before trying again.`; }
  return out;
}
/** A transaction response (T01/T03/T05) -> result. */
function paxToResult(m, ctx) {
  const lay = PAX_LAYOUT[m.cmd] || PAX_LAYOUT.T01;
  const g = i => (i === undefined ? '' : str(m.rest[i]));
  const sp = i => g(i).split(US);
  return paxBuild(m, { host: sp(lay.host), amt: sp(lay.amount), acct: sp(lay.acct), trace: sp(lay.trace), add: paxAdditional(g(lay.add)) }, paxCodeInfo(m.code), ctx || {});
}
/** A Local Detail Report record (R03) -> result. The record's own host response code says if it was approved. */
function paxRecordToResult(m, ctx) {
  const lay = PAX_LAYOUT.R03;
  const g = i => str(m.rest[i]);
  const parts = { host: g(lay.host).split(US), amt: g(lay.amount).split(US), acct: g(lay.acct).split(US), trace: g(lay.trace).split(US), add: paxAdditional(g(lay.add)) };
  const hc = str(parts.host[0]);
  const approved = /^0{1,6}$|^10$/.test(hc) && toCents(parts.amt[0]) > 0;
  return paxBuild(m, parts, approved ? { ok: true } : { declined: true }, ctx || {});
}

/* One request on one TCP connection (spec 3.4). Resolves with the list of response messages, rejects with Error{kind, sent}:
 *   unreachable = could not connect, or the terminal refused the message (NAK) -> nothing was started, safe to try again
 *   noack / timeout / dropped / badlrc = the request went out but there was no clean answer -> outcome unknown
 * o: {timeoutMs, safeResend (non-money commands may be sent again when there is no ACK), abortFields, track} */
function paxTcp(host, port, fields, o) {
  return new Promise((resolve, reject) => {
    const reqFrame = paxFrame(fields);
    const sock = new net.Socket();
    const rd = new PaxReader();
    let state = 'connect', done = false, sent = false, attempts = 0, badIn = 0, respMs = o.timeoutMs;
    let cur = null; const msgs = [];
    let tConn, tAck, tResp, tColl;
    const timers = () => { clearTimeout(tConn); clearTimeout(tAck); clearTimeout(tResp); clearTimeout(tColl); };
    const finish = (err, val) => {
      if (done) return; done = true; timers();
      if (err) { try { sock.destroy(); } catch (e) { /* ignore */ } reject(err); return; }
      try { sock.end(); } catch (e) { /* ignore */ }
      setTimeout(() => { try { sock.destroy(); } catch (e) { /* ignore */ } }, 500).unref();
      resolve(val);
    };
    const fail = (kind, msg) => { const e = new Error(msg); e.kind = kind; e.sent = sent; finish(e); };
    const collected = () => { if (cur) { msgs.push(Object.assign(paxParseText(cur.text), { status: cur.status })); cur = null; } return msgs; };
    const done_ = () => { const r = collected(); if (r.length) finish(null, r); else fail('dropped', 'Lost the connection to the terminal'); };
    const send = () => { attempts++; state = 'ack'; sock.write(reqFrame); clearTimeout(tAck); tAck = setTimeout(() => {
      // spec 3.4.7: no ACK within 3 seconds. A card payment is never sent twice: only harmless commands are repeated.
      if (o.safeResend && attempts < 3) send(); else fail('noack', 'The terminal did not acknowledge the request');
    }, o.ackMs || 3000); };
    const gotAck = () => { clearTimeout(tAck); if (state === 'ack') { state = 'resp'; clearTimeout(tResp); tResp = setTimeout(() => fail('timeout', 'The terminal did not answer in time'), respMs); } };
    if (o.track) {
      o.track.alive = true;
      o.track.abort = () => { if (done || !sent) return false; try { sock.write(paxFrame(o.abortFields)); return true; } catch (e) { return false; } };  // spec 5.1.8 Cancel (A14), no response
      o.track.setDeadline = ms => { respMs = ms; if (state === 'resp') { clearTimeout(tResp); tResp = setTimeout(() => fail('timeout', 'The terminal did not answer in time'), ms); } };
    }
    tConn = setTimeout(() => fail('unreachable', `Could not connect to the terminal at ${host}:${port}`), 8000);
    sock.setNoDelay(true);
    sock.on('connect', () => { clearTimeout(tConn); sent = true; send(); });
    sock.on('data', d => {
      for (const ev of rd.push(d)) {
        if (done) return;
        if (ev.t === 'nak') {                                       // spec 3.4.2: terminal got a damaged request, send it again (it has not started anything)
          if (state !== 'ack') continue;
          if (attempts < 3) send(); else fail('unreachable', 'The terminal did not accept the message (checksum errors)');
        } else if (ev.t === 'ack') {
          gotAck();
        } else if (ev.t === 'eot') {
          if (state === 'collect') { done_(); return; }
        } else if (ev.t === 'frame') {
          if (state === 'ack') gotAck();                            // an answer is proof that the request arrived
          if (!ev.ok) {                                             // spec 3.4.3 / 3.4.6: bad LRC -> NAK, the terminal sends it again
            if (++badIn >= 3) { fail('badlrc', 'The terminal answer was damaged three times'); return; }
            sock.write(Buffer.from([NAK])); continue;
          }
          sock.write(Buffer.from([ACK]));
          clearTimeout(tResp);
          const i = ev.data.indexOf(FS), status = ev.data.slice(0, i), body = ev.data.slice(i + 1);
          // status 1 = the answer is cut into several packets, join them (spec 3.4.10); a new "cmd FS" start means the next record (spec 3.4.8)
          if (cur && cur.status === '1' && !body.startsWith(paxParseText(cur.text).cmd + FS)) { cur.text += body; cur.status = status; }
          else { collected(); cur = { status, text: body }; }
          state = 'collect'; clearTimeout(tColl); tColl = setTimeout(done_, cur.status === '1' ? 3000 : 1500);
        }
      }
    });
    sock.on('error', e => { if (state === 'connect') fail('unreachable', `Could not connect to the terminal at ${host}:${port} (${e.code || e.message})`); else if (state === 'collect') done_(); else fail('dropped', 'Lost the connection to the terminal'); });
    sock.on('close', () => { if (done) return; if (state === 'connect') fail('unreachable', `Could not connect to the terminal at ${host}:${port}`); else if (state === 'collect') done_(); else fail('dropped', 'Lost the connection to the terminal'); });
    sock.connect(port, host);
  });
}


function poslinkDriver(cfg, hooks) {
  const host = str(cfg.termIp).trim();
  const port = +cfg.termPort || 10009;                                  // spec 2.1.3: default port 10009
  const ver = str(cfg.termPaxVersion).trim() || '1.28';                 // protocol version sent in every command (the spec's own worked examples use 1.28)
  const timeoutMs = Math.max(1, +cfg.termTimeoutSec || 300) * 1000;    // spec 3.4.1: the register waits up to 300 seconds
  const lookupDelay = cfg.termPaxLookupDelayMs !== undefined ? +cfg.termPaxLookupDelayMs : 3000;
  const receipt = str(cfg.termPaxReceipt).trim();                       // '' = leave it to the terminal; 0..3 = RECEIPTPRINT (spec 5.8.11)
  const active = hooks.active;
  const add = () => receipt === '' ? '' : 'RECEIPTPRINT=' + receipt;
  const request = (fields, o) => {
    if (!host) { const e = new Error('No terminal IP address is set (Hotel Desk, Setup, Card Terminal).'); e.kind = 'unreachable'; return Promise.reject(e); }
    return paxTcp(host, port, fields, Object.assign({ abortFields: ['A14', ver], ackMs: +cfg.termPaxAckMs || 3000 }, o));
  };
  /* Cancel on a fresh connection, for when the first one is gone (spec 5.1.8: A14 has no answer) */
  async function abortFresh() {
    if (!host) return false;
    return new Promise(res => {
      const s = new net.Socket(); let ok = false;
      const end = () => { try { s.destroy(); } catch (e) { /* ignore */ } res(ok); };
      const t = setTimeout(end, 1500);
      s.on('connect', () => { ok = true; s.write(paxFrame(['A14', ver])); });
      s.on('data', () => { clearTimeout(t); end(); });
      s.on('error', () => { clearTimeout(t); end(); });
      s.on('close', () => { clearTimeout(t); end(); });
      s.connect(port, host);
    });
  }
  /* Ask the terminal for what it did with an ECR reference or transaction number: Local Detail Report R02, all results (spec 5.4.2) */
  async function lookup({ ref, tranNo }, tries, ctx) {
    for (let i = 0; i < tries; i++) {
      if (i > 0) await sleep(lookupDelay);
      let msgs;
      try { msgs = await request(['R02', ver, '00', '', '', '', str(tranNo), '', paxRef(ref), '', '2'], { timeoutMs: 15000, safeResend: true }); } catch (e) { continue; }
      const recs = msgs.filter(m => m.cmd === 'R03' && m.code === '000000' && (!ref || str(str(m.rest[PAX_LAYOUT.R03.trace]).split(US)[1]) === paxRef(ref)));
      if (recs.length) { const r = paxRecordToResult(recs[recs.length - 1], ctx || {}); return { found: true, result: r }; }
    }
    return { found: false };
  }
  /** Run a command that moves money. Timeout / lost link: cancel, look it up, otherwise "unknown". It is NEVER sent again. */
  async function money(fields, label, ctx) {
    const track = {}; active.track = track;
    const ref = ctx.ref;
    try {
      const msgs = await request(fields, { timeoutMs, safeResend: false, track });
      const m = msgs[0];
      if (!/^(T01|T03|T05)$/.test(m.cmd)) return failure(`${label}: the terminal answered ${m.cmd} ${m.code} ${m.msg}`.trim(), { errorCode: m.code });
      return paxToResult(m, ctx);
    } catch (e) {
      if (e.kind === 'unreachable') return failure(e.message, { unreachable: true });
      if (!active.cancelRequested) { try { await abortFresh(); } catch (x) { /* ignore */ } }
      if (ctx.kind === 'sale' || ctx.kind === 'refund' || ctx.kind === 'void') {
        const l = await lookup({ ref }, 3, ctx);
        if (l.found && (l.result.ok || l.result.errorCode)) { l.result.recovered = true; if (!l.result.ok && l.result.message) l.result.message += ' (checked on the terminal)'; return l.result; }
      }
      return failure(`${label}: unknown result. Look at the terminal screen or its receipt to see if the card was charged. Do not run it again until you know.`, { unknown: true });
    }
  }
  const amount = (c, extra) => String(Math.round(c)) + (extra || '');
  const need = cents => (Math.round(cents) > 0 ? null : failure('The amount must be more than zero.'));
  const cmdOf = mode => (mode === 'debit' ? 'T02' : /^ebt/.test(mode) ? 'T04' : 'T00');
  const edcOf = mode => (mode === 'debit' ? 'debit' : /^ebt/.test(mode) ? 'ebt' : 'credit');
  const ebtType = mode => (mode === 'ebt_cash' ? 'C' : 'F');                  // spec 5.8.2 EBT type: C cash benefits, F food stamp
  /** Request fields. Order per spec 5.2.1.1 (T00), 5.2.2.1 (T02), 5.2.3.1 (T04). */
  function txnFields(mode, type, amountInfo, ref) {
    const cmd = cmdOf(mode), trace = ref + US + ref;                        // ECR reference number + invoice number
    const acct = /^ebt/.test(mode) && type !== '23' && type !== '16' ? US + US + US + ebtType(mode) : '';
    if (cmd === 'T00') return ['T00', ver, type, amountInfo, acct, trace, '', '', '', '', add()];          // type, amount, account, trace, AVS, cashier, commercial, MOTO, additional
    return [cmd, ver, type, amountInfo, acct, trace, '', add()];                                         // type, amount, account, trace, cashier, additional
  }
  const refOf = o => paxRef(o && o.ref) || ('R' + String(Date.now()).slice(-9));
  function saleOrReturn(type, kind) {
    return o => {
      const bad = need(o.cents); if (bad) return Promise.resolve(bad);
      const mode = o.mode || 'credit', ref = refOf(o);
      let amt = amount(o.cents);
      // Debit and EBT cash can ask for cash back on the terminal. Say "0" so it does not prompt (spec 5.8.1 Cash Back Amount). Surcharge is left empty: the terminal uses its own setting.
      if (kind === 'sale' && (mode === 'debit' || mode === 'ebt_cash')) amt = amount(o.cents, US + US + Math.max(0, Math.round(o.cashbackCents || 0)));
      return money(txnFields(mode, type, amt, ref), kind === 'sale' ? 'Card payment' : 'Card refund', { kind, mode, edc: edcOf(mode), requestedCents: Math.round(o.cents), ref });
    };
  }
  /* The card type (credit / debit / EBT) of an earlier payment, from the terminal's own record of its transaction number (R03 "EDC Type", spec 4.2) */
  async function modeByTran(tranNo) {
    try {
      const msgs = await request(['R02', ver, '00', '', '', '', str(tranNo), '', '', '', '2'], { timeoutMs: 15000, safeResend: true });
      const rec = msgs.find(m => m.cmd === 'R03' && m.code === '000000');
      const edc = rec ? str(rec.rest[PAX_LAYOUT.R03.edc]) : '';
      return edc === '02' ? 'debit' : edc === '03' ? 'ebt_food' : 'credit';
    } catch (e) { return 'credit'; }
  }

  return {
    name: 'poslink',
    /** Initialize A00 (spec 5.1.1): shows model, serial number and software of the terminal. */
    test: async () => {
      let msgs;
      try { msgs = await request(['A00', ver], { timeoutMs: 15000, safeResend: true }); }
      catch (e) { return failure(e.message, { unreachable: e.kind === 'unreachable' }); }
      const m = msgs[0];
      if (m.cmd !== 'A01') return failure(`The terminal answered ${m.cmd || 'something unexpected'} (is this a PAX terminal on port ${port}?)`);
      const r = emptyResult(), a = paxAdditional(m.rest[6]);
      r.ok = m.code === '000000'; r.errorCode = m.code;
      r.serial = str(m.rest[0]); r.model = str(m.rest[1]); r.firmware = str(m.rest[2]); r.appName = str(a.APPNAME); r.appVersion = str(a.APPVERSION);
      const activated = str(m.rest[9]);
      r.raw = { CMD: m.cmd, CODE: m.code, SN: r.serial, MODEL: r.model, OS_VERSION: r.firmware, APPNAME: r.appName, APPVERSION: r.appVersion, ACTIVATED: activated, LICENSE_EXPIRY: str(m.rest[10]) };
      const bits = [r.model && 'PAX ' + r.model.replace(/^PAX\s*/i, ''), r.serial && 'serial ' + r.serial, r.firmware && 'firmware ' + r.firmware, (r.appName || r.appVersion) && `app ${r.appName} ${r.appVersion}`.trim()].filter(Boolean);
      if (r.ok && activated === 'N') { r.ok = false; r.message = 'The terminal answered but its payment app is not activated. ' + bits.join(', '); }
      else r.message = r.ok ? 'Terminal answered. ' + bits.join(', ') : (m.msg || 'The terminal did not accept Initialize') + ' (' + m.code + ')';
      return r;
    },
    sale: saleOrReturn('01', 'sale'),                               // Transaction Type 01 SALE (spec 4.4)
    refund: saleOrReturn('02', 'refund'),                           // 02 RETURN
    /** Void by terminal transaction number: Transaction Type 16 VOID, no amount, transaction number in the Trace group (spec 5.2.1.1 note). */
    void: async ({ tranNo, ref, mode } = {}) => {
      if (!str(tranNo)) return failure('There is no terminal transaction number for this payment, so it cannot be voided here.');
      const r = refOf({ ref }), md = mode || await modeByTran(tranNo);
      const trace = r + US + r + US + US + str(tranNo);
      const cmd = cmdOf(md), f = cmd === 'T00' ? ['T00', ver, '16', '', '', trace, '', '', '', '', add()] : [cmd, ver, '16', '', '', trace, '', add()];
      return money(f, 'Void', { kind: 'void', mode: md, edc: edcOf(md), requestedCents: 0, ref: r });
    },
    /** BatchClose B00 (spec 5.3.1). */
    settle: async () => {
      const track = {}; active.track = track;
      let msgs;
      try { msgs = await request(['B00', ver, ''], { timeoutMs, safeResend: false, track }); }
      catch (e) {
        if (e.kind === 'unreachable') return failure(e.message, { unreachable: true });
        return failure('Close batch: unknown result. Look at the terminal screen or its batch report to see if it closed. Do not run it again until you know.', { unknown: true });
      }
      const m = msgs[0], out = emptyResult();
      if (m.cmd !== 'B01') return failure(`Close batch: the terminal answered ${m.cmd} ${m.code} ${m.msg}`.trim());
      const sum = s => str(s).split('=').reduce((a, x) => a + toCents(x), 0);
      const host = str(m.rest[0]).split(US), a = paxAdditional(m.rest[6]);
      const count = sum(m.rest[1]), total = sum(m.rest[2]);
      out.ok = ['000000', '000029', '000300'].includes(m.code);   // 000029 some records failed, 000300 closed but out of balance: closed, with a warning
      out.errorCode = m.code; out.batchNo = str(host[5]); out.totalCents = total; out.count = count;
      out.raw = safeRaw({ CMD: m.cmd, CODE: m.code, MESSAGE: m.msg, SALE_COUNT: String(count), TOTAL_AMOUNT: String(total), TOTAL_COUNT: str(m.rest[1]), TOTAL_BY_TYPE: str(m.rest[2]), TID: str(m.rest[4]), MID: str(m.rest[5]) });
      if (out.ok) out.message = m.code === '000029' ? `Batch closed, but ${a.FAILEDCOUNT || 'some'} records failed to upload. Ask Kurv about the failed records.` : m.code === '000300' ? 'Batch closed, but it is OUT OF BALANCE. Call Kurv to reconcile it.' : 'Batch closed';
      else out.message = PAX_FRIENDLY[m.code] || m.msg || `The terminal could not close the batch (${m.code})`;
      return out;
    },
    /** Status of an earlier card request: Local Detail Report R02 by ECR reference (or terminal transaction number). */
    status: async ({ ref, tranNo, mode } = {}) => {
      if (!paxRef(ref) && !str(tranNo)) return failure('Give the ECR reference or the transaction number to look up.');
      const l = await lookup({ ref, tranNo }, 1, { kind: 'sale', mode, edc: edcOf(mode || 'credit') });
      if (!l.found) return failure('The terminal has no record of that request.', { errorCode: 'NF' });
      return l.result;
    },
    /** Cancel A14 (spec 5.1.8): sent on the open connection . The terminal answers the original request with 100002 ABORTED. */
    cancel: async () => {
      const t = active.track;
      if (t && t.abort && t.abort()) return Object.assign(emptyResult(), { ok: true, message: 'Cancel sent to the terminal' });
      const sentOk = await abortFresh();
      return sentOk ? Object.assign(emptyResult(), { ok: true, message: 'Cancel sent to the terminal' }) : failure('Could not send cancel to the terminal.');
    },
    shortenAfterCancel: ms => { const t = active.track; if (t && t.setDeadline) t.setDeadline(ms); }
  };
}


/* ---------- what leaves the helper / the app: ONLY these fields ---------- */
// status: approved | partial | declined | cancelled | unknown | error   (test, batch and cancel answer ok | unknown | error)
//   error = nothing was charged (could not connect, terminal busy, request refused). unknown = the card may have been charged: look at the terminal.
function toHotelResult(r, ctx) {
  ctx = ctx || {}; r = r || {};
  let status;
  if (r.unknown) status = 'unknown';
  else if (r.ok && ['test', 'batch', 'cancel'].includes(ctx.op)) status = 'ok';
  else if (r.ok && r.partial) status = 'partial';
  else if (r.ok) status = 'approved';
  else if (r.cancelled) status = 'cancelled';
  else if (r.declined) status = 'declined';
  else status = 'error';
  const o = { status, message: str(r.message).slice(0, 300), ecr: str(ctx.ref).slice(0, 16), op: str(ctx.op) };
  if (status === 'approved' || status === 'partial') {
    o.approvedCents = Math.max(0, Math.round(r.approvedCents || 0)); o.brand = str(r.brand).slice(0, 20); o.last4 = last4Of(r.last4); o.entry = str(r.entry).slice(0, 10);
    o.authCode = str(r.authCode).replace(/[^A-Za-z0-9]/g, '').slice(0, 12); o.tranNo = str(r.tranNo).replace(/\D/g, '').slice(0, 12);
    if (r.surchargeCents > 0) o.surchargeCents = Math.round(r.surchargeCents);   // the terminal added a fee of its own: Hotel Desk warns about it (Dec 25 2026)
  } else o.approvedCents = 0;
  if (r.recovered) o.recovered = true;
  if (r.busy) o.busy = true;
  if (r.unreachable) o.unreachable = true;
  if (ctx.op === 'batch' && r.ok) { o.batchNo = str(r.batchNo).replace(/\D/g, '').slice(0, 8); o.batchTotalCents = Math.round(r.totalCents || 0); o.batchCount = Math.round(r.count || 0); }
  if (ctx.op === 'test') { o.model = str(r.model).slice(0, 30); o.serial = str(r.serial).replace(/[^A-Za-z0-9]/g, '').slice(0, 20); o.firmware = str(r.firmware).slice(0, 30); o.appName = str(r.appName).slice(0, 30); o.appVersion = str(r.appVersion).slice(0, 30); }
  return o;
}

/* ---------- one request at a time per terminal, with the same answer for the same ECR reference ---------- */
// A request is { op: sale|refund|void|test|batch|lookup|cancel, ip, port, version, timeoutSec, cents, ref, tranNo }.
// Asking again with an ECR reference that is running or finished gets the SAME answer: the money request is never sent a second time.
function createRunner(opts) {
  opts = opts || {};
  const slots = new Map();                       // "ip:port" -> { busy, active, driver, key }
  const known = new Map();                       // "op:ref" -> { at, promise }  (kept 15 minutes)
  const slotOf = q => {
    const k = str(q.ip).trim() + ':' + (+q.port || 10009); let s = slots.get(k);
    if (!s) { s = { busy: '', active: { ref: '', cancelRequested: false, track: null }, driver: null, key: '' }; slots.set(k, s); }
    const key = JSON.stringify([q.version, q.timeoutSec, opts.lookupDelayMs, opts.receipt, opts.ackMs]);
    if (!s.driver || s.key !== key) { s.driver = poslinkDriver({ termIp: q.ip, termPort: q.port, termPaxVersion: q.version, termTimeoutSec: q.timeoutSec, termPaxLookupDelayMs: opts.lookupDelayMs, termPaxAckMs: opts.ackMs, termPaxReceipt: opts.receipt }, { active: s.active }); s.key = key; }
    return s;
  };
  const clean = () => { const t = Date.now() - 15 * 60e3; for (const [k, v] of known) if (v.at < t) known.delete(k); };
  async function exec(q) {
    const s = slotOf(q), d = s.driver, ref = q.ref ? paxRef(q.ref) : '';
    if (q.op === 'cancel') {
      s.active.cancelRequested = true;
      const r = await d.cancel({ ref }); if (s.busy && d.shortenAfterCancel) d.shortenAfterCancel(20000);
      return toHotelResult(r, { op: 'cancel', ref });
    }
    if (q.op === 'lookup') {
      const r = await d.status({ ref, tranNo: q.tranNo, mode: 'credit' });
      if (r.errorCode === 'NF') return Object.assign(toHotelResult(r, { op: 'lookup', ref }), { notFound: true });
      return toHotelResult(r, { op: 'lookup', ref });
    }
    if (s.busy) return toHotelResult({ message: 'The terminal is busy with another request. Wait for it to finish.', busy: true }, { op: q.op, ref });
    s.busy = q.op; s.active.cancelRequested = false; s.active.track = null;
    try {
      let r;
      if (q.op === 'test') r = await d.test();
      else if (q.op === 'batch') r = await d.settle();
      else if (q.op === 'sale') r = await d.sale({ mode: 'credit', cents: q.cents, ref });
      else if (q.op === 'refund') r = await d.refund({ mode: 'credit', cents: q.cents, ref });
      else if (q.op === 'void') r = await d.void({ tranNo: q.tranNo, ref, mode: 'credit' });
      else r = failure('Unknown card request.');
      return toHotelResult(r, { op: q.op, ref });
    } catch (e) { return toHotelResult(failure(String(e && e.message || e), { unreachable: true }), { op: q.op, ref }); }
    finally { s.busy = ''; s.active.track = null; }
  }
  return {
    isBusy: q => !!slotOf(q).busy,
    run(q) {
      clean(); const ref = q.ref ? paxRef(q.ref) : '', money = ['sale', 'refund', 'void'].includes(q.op);
      if (money && !ref) return Promise.resolve(toHotelResult({ message: 'A card request needs its ECR reference.' }, { op: q.op, ref }));
      if (money) {
        const k = q.op + ':' + ref, had = known.get(k); if (had) return had.promise;
        const p = exec(q); known.set(k, { at: Date.now(), promise: p }); return p;
      }
      return exec(q);
    }
  };
}

module.exports = { poslinkDriver, createRunner, toHotelResult, paxLrc, paxFrame, paxRef, PaxReader, paxParseText, paxAdditional, paxToResult, paxRecordToResult, paxCodeInfo, last4Of };
