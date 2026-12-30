'use strict';
// Computer mode: the AI looks at the whole PC screen and clicks and types in any program (like Claude's computer use).
// The loop is the same idea as agent.js: look -> ask the server -> do it -> repeat. Everything that touches Windows or Electron is passed in,
// so the loop can be tested with fakes:
//   screen: { capture() -> { shot (base64 JPEG), width, height (REAL pixels of the screen) } }
//   input:  { move, click(x,y,button,count), wheel(x,y,delta), type(text), keys(combo), cursor() -> {x,y}, focused(), windows() }
//   ui:     { begin(), end(), hideApp(), showApp() }   (hides the TrivediAI window and shows the Stop bar / orange border; end() puts everything back)
//   net:    { step(body, signal) -> id, read(id, signal) -> {done, action, error} }
const { toPixels } = require('./wininput');
const { SENSITIVE_RE } = require('./safety');

const MAX_STEPS = 60, POLL_MS = 1000, POLL_MAX_MS = 4 * 60 * 1000, MOVED_PX = 150;
const sleepReal = ms => new Promise(r => setTimeout(r, ms));
class Stopped extends Error {}

// Key presses that can save, send or delete: ask first.
const RISKY_KEYS = /(^|\+)(enter|delete|del)$|^ctrl\+s$|^ctrl\+shift\+s$|^alt\+f4$|^(cmd|command|win|windows)\+(shift\+)?(s|q)$/;

class Computer {
  constructor({ task, taskId, screen, input, ui, net, emit, maxSteps, sleep }) {
    this.task = task; this.taskId = taskId; this.screen = screen; this.input = input; this.ui = ui; this.net = net;
    this.emit = ev => emit(Object.assign({ taskId }, ev));
    this.maxSteps = maxSteps || MAX_STEPS; this.sleep = sleep || sleepReal; this.history = []; this.stopped = false; this.waiter = null; this.abort = new AbortController();
    this.finished = false; this.size = null; this.expect = null;
  }
  stop() {
    if (this.finished) return; this.stopped = true; try { this.abort.abort(); } catch (e) { /* ok */ }
    if (this.waiter) { const w = this.waiter; this.waiter = null; w({ stopped: true }); }
  }
  reply(r) { if (this.waiter) { const w = this.waiter; this.waiter = null; w(r || {}); } }
  wait() { return new Promise(res => { this.waiter = res; }); }
  check() { if (this.stopped) throw new Stopped(); }

  async run() {
    try {
      await this.ui.begin(); this.check();
      this.expect = await this.input.cursor().catch(() => null);
      for (let step = 1; step <= this.maxSteps; step++) {
        this.check();
        const cap = await this.screen.capture(); this.check();
        this.size = { width: cap.width, height: cap.height };
        let focused = '', apps = [];
        try { focused = await this.input.focused(); apps = await this.input.windows(); } catch (e) { /* the list is only a help */ }
        apps = apps.filter(t => t && t !== 'TrivediAI').slice(0, 40);
        const id = await this.net.step({ mode: 'screen', task: this.task, history: this.history.slice(-30), screen: { width: cap.width, height: cap.height, apps, focused: focused === 'TrivediAI' ? '' : focused }, shot: cap.shot }, this.abort.signal);
        const action = await this.poll(id); this.check();
        const end = await this.doAction(action, step); this.check();
        if (end) { this.finished = true; return; }
      }
      this.finished = true;
      await this.ui.showApp();
      this.emit({ type: 'error', say: 'I stopped after ' + this.maxSteps + ' steps without finishing. You can ask me to carry on.' });
    } catch (e) {
      this.finished = true;
      try { await this.ui.showApp(); } catch (x) { /* ok */ }
      if (e instanceof Stopped || this.stopped) this.emit({ type: 'stopped' });
      else this.emit({ type: 'error', say: e && e.message ? e.message : 'Something went wrong.' });
    } finally {
      try { await this.ui.end(); } catch (e) { /* ok */ }
    }
  }
  async poll(id) {
    const t0 = Date.now(); let bad = 0;
    while (Date.now() - t0 < POLL_MAX_MS) {
      this.check();
      let r;
      try { r = await this.net.read(id, this.abort.signal); bad = 0; }
      catch (e) { if (this.stopped) throw new Stopped(); if (e && e.fatal) throw e; if (++bad >= 4) throw new Error('Lost the connection to TrivediAI. Check the internet and try again.'); r = null; }
      if (r && r.error) throw new Error(String(r.error));
      if (r && r.done) { if (!r.action || typeof r.action !== 'object') throw new Error('The AI sent an answer the app could not read.'); return r.action; }
      await this.sleep(POLL_MS);
    }
    throw new Error('The AI took too long to answer (over 4 minutes).');
  }
  note(a, result) {
    this.history.push({ do: a.do, x: a.x, y: a.y, text: a.text, keys: a.keys, name: a.name, direction: a.direction, say: a.say, result: String(result || '').slice(0, 300) });
    if (this.history.length > 30) this.history.shift();
  }
  // show the chat, ask, wait, hide the chat again. Returns the person's reply.
  async askPerson(ev) {
    await this.ui.showApp(); this.emit(ev);
    const r = await this.wait(); this.check();
    await this.ui.hideApp(); this.check();
    return r;
  }
  px(a) { return toPixels(a.x, a.y, this.size.width, this.size.height); }

  async doAction(a, step) {
    const kind = String(a.do || '');
    const say = String(a.say || defaultSay(kind, a));
    if (kind === 'done') { await this.ui.showApp(); this.emit({ type: 'done', answer: String(a.answer || a.say || 'Finished.'), step }); return true; }
    if (kind === 'ask_user') {
      const r = await this.askPerson({ type: 'ask', say: String(a.answer || a.say || 'I need your help with this step.'), step });
      if (r.done) { await this.ui.showApp(); this.emit({ type: 'done', answer: 'Stopped here, as you asked.', step }); return true; }
      this.note(a, String(r.text || '') || 'The person pressed Continue'); this.expect = await this.input.cursor().catch(() => null); return false;
    }
    const known = ['click', 'double_click', 'right_click', 'type', 'key', 'scroll', 'open_app', 'wait'];
    if (!known.includes(kind)) { this.note(a, 'Unknown action'); return false; }

    // The person moved the real mouse: stop and ask before doing anything (the screen may not be what the AI saw).
    const now = await this.input.cursor().catch(() => null);
    if (now && this.expect && Math.hypot(now.x - this.expect.x, now.y - this.expect.y) > MOVED_PX) {
      const r = await this.askPerson({ type: 'ask', say: 'You moved the mouse. Do you want to take over?', takeover: true, step });
      if (r.done) { await this.ui.showApp(); this.emit({ type: 'done', answer: 'Stopped here, as you asked.', step }); return true; }
      this.note(a, 'The person moved the mouse, so that step was not done. Look at the screen again.'); this.expect = await this.input.cursor().catch(() => null); return false;
    }

    // Passwords, codes and card or bank numbers: the person types these, never the AI.
    if (kind === 'type' && SENSITIVE_RE.test(say)) {
      const r = await this.askPerson({ type: 'ask', say: 'This looks like a private box (password, code or card number). Please type it yourself, then press Continue.', sensitive: true, step });
      if (r.done) { await this.ui.showApp(); this.emit({ type: 'done', answer: 'Stopped here, as you asked.', step }); return true; }
      this.note(a, 'The person typed it themselves (the app never sees it).'); this.expect = await this.input.cursor().catch(() => null); return false;
    }
    // Saving, sending, deleting, installing, opening a program: a Yes first.
    const askFirst = a.risky === true || kind === 'open_app' || (kind === 'key' && RISKY_KEYS.test(String(a.keys || '').toLowerCase().replace(/\s+/g, '')));
    if (askFirst) {
      const r = await this.askPerson({ type: 'confirm', say, label: kind === 'open_app' ? String(a.name || '') : '', step });
      if (!r.yes) { this.note(a, 'The person said no'); return false; }
    }
    this.emit({ type: 'step', say, step });
    let result = '';
    try {
      if (kind === 'click' || kind === 'double_click' || kind === 'right_click') {
        const p = this.px(a); await this.input.click(p.x, p.y, kind === 'right_click' ? 'right' : 'left', kind === 'double_click' ? 2 : 1);
        result = kind === 'double_click' ? 'Double-clicked.' : kind === 'right_click' ? 'Right-clicked.' : 'Clicked.';
      } else if (kind === 'type') { await this.input.type(String(a.text == null ? '' : a.text)); result = 'Typed.'; }
      else if (kind === 'key') { await this.input.keys(String(a.keys || '')); result = 'Pressed ' + a.keys + '.'; }
      else if (kind === 'scroll') {
        const p = this.px(a), n = Math.max(1, Math.min(10, Math.round(Number(a.amount) || 3)));
        await this.input.wheel(p.x, p.y, (a.direction === 'up' ? 1 : -1) * 120 * n); result = 'Scrolled ' + (a.direction === 'up' ? 'up' : 'down') + '.';
      } else if (kind === 'open_app') {
        const name = String(a.name || '').slice(0, 60);
        await this.input.keys('win'); await this.sleep(700); await this.input.type(name); await this.sleep(900); await this.input.keys('enter'); await this.sleep(1500);
        result = 'Opened ' + name + ' from the Start menu.';
      } else if (kind === 'wait') { await this.sleep(2000); result = 'Waited.'; }
      await this.sleep(kind === 'wait' ? 0 : 900);   // let the program react before the next look
    } catch (e) { result = 'That did not work: ' + (e && e.message ? e.message : 'unknown problem'); }
    this.expect = await this.input.cursor().catch(() => null);
    this.note(a, result || 'Done'); return false;
  }
}
function defaultSay(kind, a) {
  return kind === 'click' ? 'Click' : kind === 'double_click' ? 'Double-click' : kind === 'right_click' ? 'Right-click' : kind === 'type' ? 'Type some words' : kind === 'key' ? 'Press ' + (a.keys || 'a key')
    : kind === 'scroll' ? 'Scroll ' + (a.direction === 'up' ? 'up' : 'down') : kind === 'open_app' ? 'Open ' + (a.name || 'a program') : 'Wait a moment';
}
module.exports = { Computer, MAX_STEPS, MOVED_PX };
