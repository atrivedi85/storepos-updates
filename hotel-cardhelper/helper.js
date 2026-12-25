#!/usr/bin/env node
'use strict';
// Hotel Desk Card Helper: runs on the front-desk Windows PC. It keeps ONE outbound connection to trivedipos.com and, when Hotel Desk asks,
// talks to the PAX card terminal on the hotel's own network (POSLink, TCP port 10009). Nothing connects INTO this PC.
// Only the safe answer goes back (approved / declined / unknown, amount, card type, last 4, authorization code): never a full card number.
//   node helper.js                 run (asks for the pairing code the first time)
//   node helper.js --pair CODE     pair with a code from Hotel Desk (Setup, Card Terminal, "Pair a card helper")
//   node helper.js --unpair        forget the pairing on this PC (also remove it in Hotel Desk)
//   node helper.js --status        say whether this PC is paired
//   node helper.js --autostart on|off   start by itself when Windows starts (it also asks once, right after pairing)
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const https = require('https');
const readline = require('readline');
const POSLINK = (() => { try { return require('../terminal/poslink.js'); } catch (e) { return require('./poslink.js'); } })();   // bundle.js puts poslink.js inside the single-file build
const { WebSocketLite } = require('./ws-lite.js');

const VERSION = '1.1.0', DEFAULT_SERVER = 'https://trivedipos.com';
const MONEY = ['sale', 'refund', 'void'];

function configDir() { return process.env.HOTELDESK_CARDHELPER_DIR || (process.env.APPDATA ? path.join(process.env.APPDATA, 'HotelDeskCardHelper') : path.join(os.homedir(), '.hotel-desk-card-helper')); }
function loadConfig(dir) { try { return JSON.parse(fs.readFileSync(path.join(dir || configDir(), 'config.json'), 'utf8')); } catch (e) { return {}; } }
function saveConfig(c, dir) { dir = dir || configDir(); fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify(c, null, 2), { mode: 0o600 }); }

/* Start with Windows (Dec 25 2026): one small .cmd file in this person's own Startup folder that opens the helper minimized. No admin rights, nothing in the registry; "off" deletes it. */
const START_NAME = 'Hotel Desk Card Helper.cmd';
function startupDir(env) { env = env || process.env; return env.HOTELDESK_STARTUP_DIR || (env.APPDATA ? path.join(env.APPDATA, 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup') : ''); }
const startupCmd = (exe, script) => '@echo off\r\nstart "Hotel Desk Card Helper" /min "' + exe.replace(/%/g, '%%') + '"' + (script ? ' "' + script.replace(/%/g, '%%') + '"' : '') + '\r\n';
/** on: write the file (again), off: delete it. Answers true when it now starts with Windows. */
function autostart(on, o) {
  o = o || {}; const dir = o.dir !== undefined ? o.dir : startupDir(); if (!dir) throw new Error('This only works on Windows.'); const f = path.join(dir, START_NAME);
  if (!on) { try { fs.unlinkSync(f); } catch (e) { if (e.code !== 'ENOENT') throw e; } return false; }
  const packed = o.packed !== undefined ? o.packed : !!process.pkg; fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(f, startupCmd(o.exe || process.execPath, packed ? '' : (o.script || path.resolve(process.argv[1] || __filename)))); return true;
}
const startsWithWindows = dir => { dir = dir !== undefined ? dir : startupDir(); try { return !!dir && fs.existsSync(path.join(dir, START_NAME)); } catch (e) { return false; } };

/** Trade a pairing code for this PC's device token (the code is good once, for 10 minutes). */
function pair(server, code, name) {
  return new Promise((resolve, reject) => {
    const u = new URL('/hotel/cardhelper/pair', server), body = JSON.stringify({ code: String(code).trim(), name });
    const req = (u.protocol === 'https:' ? https : http).request({ host: u.hostname, port: u.port || (u.protocol === 'https:' ? 443 : 80), path: u.pathname, method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) } }, res => {
      let t = ''; res.on('data', d => { t += d; }); res.on('end', () => { let j = {}; try { j = JSON.parse(t); } catch (e) { /* not json */ } if (res.statusCode === 200 && j.token) resolve(j.token); else reject(new Error(j.error || 'The server answered ' + res.statusCode)); });
    });
    req.on('error', e => reject(new Error('Could not reach ' + u.host + ' (' + (e.code || e.message) + '). Check the internet connection.'))); req.setTimeout(20000, () => req.destroy(new Error('timeout'))); req.end(body);
  });
}

/** The connection to the website and the jobs it brings. Everything outside (websocket, terminal runner, timers, log) is passed in so tests can fake it. */
class Helper {
  constructor(o) {
    this.server = o.server || DEFAULT_SERVER; this.token = o.token; this.name = o.name || os.hostname(); this.runner = o.runner || POSLINK.createRunner();
    this.wsFactory = o.wsFactory || (u => new WebSocketLite(u)); this.log = o.log || (() => {}); this.timers = o.timers || { setTimeout, clearTimeout, setInterval, clearInterval };
    this.outbox = new Map(); this.ws = null; this.stopped = false; this.backoff = 2000; this.lastPong = 0; this.ping = null; this.state = 'offline'; this.onState = o.onState || (() => {});
  }
  url() { return this.server.replace(/^http/, 'ws').replace(/\/+$/, '') + '/hotel/cardhelper/ws?token=' + encodeURIComponent(this.token); }
  setState(s) { if (s !== this.state) { this.state = s; this.onState(s); } }
  start() { this.stopped = false; this.connect(); }
  stop() { this.stopped = true; this.timers.clearInterval(this.ping); this.timers.clearTimeout(this.retry); try { this.ws && this.ws.close(1000); } catch (e) { /* closed */ } }
  connect() {
    if (this.stopped) return; let ws; this.setState('connecting');
    try { ws = this.ws = this.wsFactory(this.url()); } catch (e) { this.log('Could not start the connection: ' + e.message); return this.later(); }
    let opened = false;
    ws.on('open', () => { opened = true; this.backoff = 2000; this.lastPong = Date.now(); this.setState('online'); this.log('Connected to Hotel Desk.'); this.send({ t: 'hello', name: this.name, v: VERSION }); for (const m of this.outbox.values()) this.send(m);   // answers the website has not confirmed yet
      this.timers.clearInterval(this.ping); this.ping = this.timers.setInterval(() => { if (Date.now() - this.lastPong > 70000) { this.log('No answer from Hotel Desk. Reconnecting.'); try { ws.close(4000); } catch (e) { /* closed */ } return; } this.send({ t: 'ping' }); }, 25000); });
    ws.on('message', raw => { let m; try { m = JSON.parse(raw); } catch (e) { return; } this.onMessage(m); });
    ws.on('error', e => { if (!opened) this.log('Could not connect: ' + (e && e.message || e)); this.lastErr = e; });
    ws.on('close', code => { this.timers.clearInterval(this.ping); this.setState('offline'); if (this.stopped) return; if (code === 4001 || (this.lastErr && this.lastErr.status === 403)) { this.log('Hotel Desk says this helper is not paired (or was removed). Run the helper again and enter a new pairing code.'); this.revoked = true; this.stopped = true; this.onRevoked && this.onRevoked(); return; } this.log('Disconnected. Trying again in ' + Math.round(this.backoff / 1000) + ' seconds.'); this.later(); });
  }
  later() { this.timers.clearTimeout(this.retry); this.retry = this.timers.setTimeout(() => this.connect(), this.backoff); this.backoff = Math.min(30000, this.backoff * 2); }
  send(m) { try { if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify(m)); } catch (e) { /* the close handler reconnects */ } }
  onMessage(m) {
    if (m.t === 'pong' || m.t === 'welcome') { this.lastPong = Date.now(); return; }
    if (m.t === 'ack') { this.outbox.delete(String(m.ecr) + ':' + String(m.op)); return; }
    if (m.t === 'job') return this.job(m);
  }
  async job(m) {
    const op = String(m.op || ''), ecr = String(m.ecr || '').slice(0, 16);
    if (!['sale', 'refund', 'void', 'test', 'batch', 'lookup', 'cancel'].includes(op) || !ecr) return;
    this.log({ sale: 'Card payment', refund: 'Card refund', void: 'Card void', test: 'Testing the terminal', batch: 'Closing the batch', lookup: 'Looking up a payment', cancel: 'Cancelling at the terminal' }[op] + (m.cents && MONEY.includes(op) ? ' of ' + (m.cents / 100).toFixed(2) : '') + ' on ' + m.ip + ':' + m.port + '. Follow the terminal.');
    const result = await this.runner.run({ op, ip: String(m.ip || ''), port: Number(m.port) || 10009, version: String(m.version || '1.28'), timeoutSec: Number(m.timeoutSec) || 300, cents: Math.round(Number(m.cents) || 0), ref: ecr, tranNo: String(m.tranNo || '') });
    this.log('Result: ' + result.status + (result.approvedCents ? ' ' + (result.approvedCents / 100).toFixed(2) : '') + (result.last4 ? ' card ending ' + result.last4 : '') + '.');
    const msg = { t: 'result', ecr, op, result }; if (op !== 'cancel') this.outbox.set(ecr + ':' + op, msg); else msg.result = { status: result.status === 'ok' ? 'ok' : 'error', message: result.message };
    this.send(msg);
  }
}

async function main(argv) {
  const dir = configDir(), arg = n => { const i = argv.indexOf('--' + n); return i >= 0 ? argv[i + 1] : ''; }, say = s => console.log(s);
  let cfg = loadConfig(dir); if (arg('server')) cfg.server = arg('server'); const server = cfg.server || DEFAULT_SERVER;
  if (argv.includes('--status')) { say(cfg.token ? 'This PC is paired with Hotel Desk (' + server + ').' : 'This PC is not paired yet.'); return; }
  if (argv.includes('--unpair')) { delete cfg.token; saveConfig(cfg, dir); say('This PC is no longer paired. Also remove it in Hotel Desk, Setup, Card Terminal.'); return; }
  if (argv.includes('--autostart')) { const on = arg('autostart') !== 'off'; try { autostart(on); say(on ? 'It will start by itself when Windows starts.' : 'It will not start by itself any more.'); } catch (e) { say('That did not work: ' + e.message); process.exitCode = 1; } return; }
  say('Hotel Desk Card Helper ' + VERSION);
  const askLine = q => { const rl = readline.createInterface({ input: process.stdin, output: process.stdout }); return new Promise(res => rl.question(q, a => { rl.close(); res(a); })); };
  let code = arg('pair');
  if (!cfg.token || code) {
    if (!code) code = await askLine('Type the pairing code from Hotel Desk (Setup, Card Terminal, "Pair a card helper"): ');
    try { cfg.token = await pair(server, code, os.hostname()); cfg.server = server; saveConfig(cfg, dir); say('Paired. This PC can now take card payments from Hotel Desk.'); }
    catch (e) { say('Pairing did not work: ' + e.message); process.exitCode = 1; return; }
    if (startupDir() && !startsWithWindows() && process.stdin.isTTY) {   // asked once: without it the front desk has to remember to open this window every morning
      const a = await askLine('Start this helper by itself every time this PC starts? Type Y or N, then Enter: ');
      if (/^\s*y/i.test(a)) { try { autostart(true); say('Done. It opens by itself, small, when Windows starts. Do not move or delete this file from where it is now.'); } catch (e) { say('That did not work: ' + e.message + ' You can still open it by hand.'); } }
    }
  }
  const h = new Helper({ server, token: cfg.token, log: s => console.log(new Date().toLocaleTimeString() + '  ' + s) });
  h.onRevoked = () => { delete cfg.token; saveConfig(cfg, dir); process.exitCode = 1; };
  say('Keep this window open while the hotel takes card payments. Press Ctrl+C to stop.'); h.start();
}
if (require.main === module) main(process.argv.slice(2)).catch(e => { console.error(e.message); process.exitCode = 1; });
module.exports = { autostart, startsWithWindows, startupCmd, startupDir, Helper, pair, loadConfig, saveConfig, configDir, VERSION };
