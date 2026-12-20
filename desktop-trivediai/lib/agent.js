'use strict';
const { isSensitiveField, isRiskyClick, isSearchField, safeUrl } = require('./safety');

const MAX_STEPS = 40, POLL_MS = 1000, POLL_MAX_MS = 4 * 60 * 1000;
const sleepReal = ms => new Promise(r => setTimeout(r, ms));
class Stopped extends Error {}

// The loop: look at the page -> ask the server what to do -> do it -> repeat.
// pane: { getState, describe, screenshot, click, hover, type, key, scroll, navigate, back, wait, settle }
// net:  { step(body, signal) -> id, read(id, signal) -> {done, action, error} }
class Agent {
  constructor({ task, taskId, pane, net, emit, maxSteps, sleep }) {
    this.task = task; this.taskId = taskId; this.pane = pane; this.net = net; this.emit = ev => emit(Object.assign({ taskId }, ev));
    this.maxSteps = maxSteps || MAX_STEPS; this.sleep = sleep || sleepReal; this.history = []; this.stopped = false; this.waiter = null; this.abort = new AbortController();
    this.finished = false;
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
      for (let step = 1; step <= this.maxSteps; step++) {
        this.check();
        const state = await this.pane.getState(); this.check();
        const shot = await this.pane.screenshot(); this.check();
        const id = await this.net.step({ task: this.task, history: this.history.slice(-30), page: { url: state.url, title: state.title, text: state.text, elements: state.elements, tooltip: state.tooltip || '' }, shot }, this.abort.signal);
        const action = await this.poll(id); this.check();
        const end = await this.doAction(action, state, step);
        if (end) { this.finished = true; return; }
      }
      this.finished = true;
      this.emit({ type: 'error', say: 'I stopped after ' + this.maxSteps + ' steps without finishing. You can ask me to carry on.' });
    } catch (e) {
      this.finished = true;
      if (e instanceof Stopped || this.stopped) this.emit({ type: 'stopped' });
      else this.emit({ type: 'error', say: e && e.message ? e.message : 'Something went wrong.' });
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
  note(a, result) { this.history.push({ do: a.do, ref: a.ref, text: a.text, url: a.url, key: a.key, say: a.say, result: String(result || '').slice(0, 300) }); if (this.history.length > 30) this.history.shift(); }

  async doAction(a, state, step) {
    const kind = String(a.do || '');
    if (kind === 'done') { this.emit({ type: 'done', answer: String(a.answer || a.say || 'Finished.'), step }); return true; }
    if (kind === 'ask_user') {
      this.emit({ type: 'ask', say: String(a.answer || a.say || 'I need your help with this step.'), step });
      const r = await this.wait(); this.check();
      if (r.done) { this.emit({ type: 'done', answer: 'Stopped here, as you asked.', step }); return true; }
      this.note(a, String(r.text || '') || 'The person pressed Continue'); return false;
    }
    const known = ['click', 'type', 'hover', 'key', 'scroll', 'navigate', 'back', 'wait'];
    if (!known.includes(kind)) { this.note(a, 'Unknown action'); return false; }
    const ref = a.ref != null ? Number(a.ref) : null;
    let meta = state.meta && ref != null ? state.meta[ref] : null;
    if (ref != null && (kind === 'click' || kind === 'type' || kind === 'hover')) { try { const live = await this.pane.describe(ref); if (live) meta = live; else { this.note(a, 'That item is not on the page any more. Look at the page again.'); return false; } } catch (e) { /* use the first read */ } }
    const label = meta ? meta.label || meta.name || meta.tag : '';
    const say = String(a.say || defaultSay(kind, a, label));
    if (kind === 'navigate' && !safeUrl(a.url)) { this.emit({ type: 'step', say, step }); this.note(a, 'Only web addresses (http or https) are allowed.'); return false; }

    // Passwords, codes and card or bank numbers: the person types these, never the AI.
    if (kind === 'type' && meta && isSensitiveField(meta)) {
      this.emit({ type: 'step', say: 'This is a private field' + (label ? ' (' + label + ')' : '') + '. You type it yourself.', step });
      try { await this.pane.click(ref); } catch (e) { /* the person can click it */ }
      this.emit({ type: 'ask', say: 'Please type ' + (label ? 'the "' + label + '"' : 'it') + ' yourself in the browser on the right, then press Continue.', sensitive: true, step });
      const r = await this.wait(); this.check();
      if (r.done) { this.emit({ type: 'done', answer: 'Stopped here, as you asked.', step }); return true; }
      this.note(a, 'The person typed it themselves (the app never sees it).'); return false;
    }
    // Anything that saves, sends, deletes, pays and so on needs a Yes.
    const enterInForm = kind === 'key' && String(a.key) === 'Enter' && this.lastTyped && !isSearchField(this.lastTyped);   // Enter after typing in a form can save or send it
    if (a.risky === true || (kind === 'click' && isRiskyClick(meta)) || enterInForm) {
      this.emit({ type: 'confirm', say, label, step });
      const r = await this.wait(); this.check();
      if (!r.yes) { this.note(a, 'The person said no'); return false; }
    }
    this.emit({ type: 'step', say, step });
    let result = '';
    try {
      if (kind === 'click') { result = await this.pane.click(ref); this.lastTyped = null; }
      else if (kind === 'hover') result = await this.pane.hover(ref);
      else if (kind === 'type') { result = await this.pane.type(ref, String(a.text == null ? '' : a.text)); this.lastTyped = meta || {}; }
      else if (kind === 'key') result = await this.pane.key(String(a.key || ''));
      else if (kind === 'scroll') result = await this.pane.scroll(a.direction === 'up' ? 'up' : 'down');
      else if (kind === 'navigate') { result = await this.pane.navigate(safeUrl(a.url)); this.lastTyped = null; }
      else if (kind === 'back') result = await this.pane.back();
      else if (kind === 'wait') result = await this.pane.wait();
      if (kind !== 'hover') await this.pane.settle();
    } catch (e) { result = 'That did not work: ' + (e && e.message ? e.message : 'unknown problem'); }
    this.note(a, result || 'Done'); return false;
  }
}
function defaultSay(kind, a, label) {
  const l = label ? ' "' + label + '"' : '';
  return kind === 'hover' ? 'Look at' + l : kind === 'click' ? 'Click' + l : kind === 'type' ? 'Type in' + l : kind === 'key' ? 'Press ' + (a.key || 'a key') : kind === 'scroll' ? 'Scroll ' + (a.direction === 'up' ? 'up' : 'down')
    : kind === 'navigate' ? 'Open ' + (a.url || 'a page') : kind === 'back' ? 'Go back' : 'Wait a moment';
}
module.exports = { Agent, MAX_STEPS };
