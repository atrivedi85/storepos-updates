'use strict';
// Works the browser pane: reads the page and does clicks, typing, keys and scrolling with real input events.
const { extractPageState } = require('./pagestate');
const { SENSITIVE_SOURCE } = require('./safety');
const { drawMarks, clearMarks } = require('./marks');

const sleep = ms => new Promise(r => setTimeout(r, ms));
const KEYS = { Enter: 'Enter', Tab: 'Tab', Escape: 'Escape', Backspace: 'Backspace', ArrowDown: 'Down', ArrowUp: 'Up' };
// finds the numbered item, also inside shadow roots (Home Assistant)
const find = ref => '((function f(r){var e=r.querySelector(\'[data-tai="' + Number(ref) + '"]\');if(e)return e;var a=r.querySelectorAll("*");for(var i=0;i<a.length;i++){if(a[i].shadowRoot){var x=f(a[i].shadowRoot);if(x)return x;}}return null;})(document))';

class Pane {
  // wc: the browser's page, or a function that gives the page of the tab shown right now (tabs, 0.6.0)
  // opts.synthetic(fn): runs fn while the app presses keys ITSELF, so the app's own Esc / Ctrl+Shift+S "stop the AI" keys can tell them from the person's (0.6.1)
  constructor(wc, opts) { this._wc = wc; this.synthetic = (opts && opts.synthetic) || (fn => fn()); }
  get wc() { return typeof this._wc === 'function' ? this._wc() : this._wc; }
  run(code) { return this.wc.executeJavaScript(code, true); }
  async getState() {
    const st = await this.run('(' + extractPageState.toString() + ')(' + JSON.stringify({ sensitive: SENSITIVE_SOURCE }) + ')');
    try { await this.run('window.__taiFloat=null'); } catch (e) { /* ok */ }   // a tooltip is told once, for the step after the hover
    return st;
  }
  describe(ref) {
    return this.run('(function(){var el=' + find(ref) + ';if(!el)return null;var t=el.tagName.toLowerCase();return {tag:t,type:t==="input"?String(el.type||"").toLowerCase():"",name:el.getAttribute("name")||"",id:el.id||"",placeholder:el.getAttribute("placeholder")||"",autocomplete:el.getAttribute("autocomplete")||"",label:(el.getAttribute("aria-label")||(el.labels&&el.labels[0]&&el.labels[0].textContent)||(t==="input"||t==="select"||t==="textarea"?"":el.textContent)||el.getAttribute("title")||"").replace(/\\s+/g," ").trim().slice(0,80)};})()');
  }
  async screenshot() {
    // numbered badges on the picture (same numbers as ELEMENTS); always taken off again, even when something fails
    try { await this.run('(' + drawMarks.toString() + ')({max:60})'); } catch (e) { /* a picture without badges is still fine */ }
    let img;
    try { img = await this.wc.capturePage(); }
    finally { try { await this.run('(' + clearMarks.toString() + ')()'); } catch (e) { /* page is gone, so are the badges */ } }
    const s = img.getSize();
    if (!s.width) return '';
    if (s.width > 1024) img = img.resize({ width: 1024, quality: 'good' });
    return img.toJPEG(60).toString('base64');
  }
  async rectOf(ref) {
    const r = await this.run('(function(){var el=' + find(ref) + ';if(!el)return null;el.scrollIntoView({block:"center",inline:"center"});var r=el.getBoundingClientRect();return {x:r.left,y:r.top,w:r.width,h:r.height};})()');
    if (!r) throw new Error('That item is not on the page any more.');
    return r;
  }
  async click(ref) {
    try { await this.run('window.__taiFloat=null'); } catch (e) { /* ok */ }
    await sleep(60);
    const r = await this.rectOf(ref); await sleep(120);
    const r2 = await this.rectOf(ref);   // after the scroll has settled
    const x = Math.round(r2.x + r2.w / 2), y = Math.round(r2.y + r2.h / 2);
    this.wc.sendInputEvent({ type: 'mouseMove', x, y });
    this.wc.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount: 1 });
    this.wc.sendInputEvent({ type: 'mouseUp', x, y, button: 'left', clickCount: 1 });
    return 'Clicked.';
  }
  // move the mouse over an item and wait, so its tooltip shows; tells what the tooltip says (icons, 0.6.2)
  async hover(ref) {
    await sleep(60);
    await this.rectOf(ref); await sleep(120);
    const r2 = await this.rectOf(ref);
    const x = Math.round(r2.x + r2.w / 2), y = Math.round(r2.y + r2.h / 2);
    await this.run('(' + extractPageState.toString() + ')({baseline:true})');   // what floats on the page before the mouse arrives
    this.wc.sendInputEvent({ type: 'mouseMove', x: x - 3, y: y - 3 });
    this.wc.sendInputEvent({ type: 'mouseMove', x, y });
    await sleep(600);
    const t = await this.run('(' + extractPageState.toString() + ')(' + JSON.stringify({ tooltipOnly: true, sensitive: SENSITIVE_SOURCE }) + ')');
    return t && t.tooltip ? 'Hovered. Tooltip: "' + t.tooltip + '"' : 'Hovered. No tooltip appeared.';
  }
  async type(ref, text) {
    const kind = await this.run('(function(){var el=' + find(ref) + ';return el?el.tagName.toLowerCase():""})()');
    if (kind === 'select') {
      const ok = await this.run('(function(){var el=' + find(ref) + ',t=' + JSON.stringify(text.toLowerCase()) + ';for(var i=0;i<el.options.length;i++){var o=el.options[i];if(o.text.toLowerCase()===t||o.value.toLowerCase()===t||o.text.toLowerCase().indexOf(t)>=0){el.selectedIndex=i;el.dispatchEvent(new Event("input",{bubbles:true}));el.dispatchEvent(new Event("change",{bubbles:true}));return true;}}return false;})()');
      return ok ? 'Chose that option.' : 'That option is not in the list.';
    }
    await this.click(ref);
    await this.run('(function(){var el=' + find(ref) + ';if(!el)return;el.focus();if(el.select&&el.tagName!=="SELECT"){try{el.select();}catch(e){}}else{document.execCommand("selectAll");}})()');
    if (text) this.wc.insertText(text); else await this.run('document.execCommand("delete")');
    return 'Typed.';
  }
  async key(name) {
    const code = KEYS[name]; if (!code) return 'That key is not allowed.';
    const wc = this.wc;
    this.synthetic(() => {
      wc.sendInputEvent({ type: 'keyDown', keyCode: code });
      if (code === 'Enter') wc.sendInputEvent({ type: 'char', keyCode: '\r' });
      wc.sendInputEvent({ type: 'keyUp', keyCode: code });
    });
    return 'Pressed ' + name + '.';
  }
  async scroll(dir) {
    const moved = await this.run('(function(){var d=' + (dir === 'up' ? -1 : 1) + ',h=window.innerHeight*0.7,se=document.scrollingElement||document.documentElement,b=se.scrollTop;window.scrollBy(0,d*h);if(se.scrollTop!==b)return "page";var best=null,bs=0,all=[];(function g(r){var a=r.querySelectorAll("*");for(var j=0;j<a.length;j++){all.push(a[j]);if(a[j].shadowRoot)g(a[j].shadowRoot);}})(document);for(var i=0;i<all.length;i++){var e=all[i];if(e.scrollHeight>e.clientHeight+20&&e.clientHeight>100){var o=getComputedStyle(e).overflowY;if(o==="auto"||o==="scroll"){var s=e.clientHeight*e.clientWidth;if(s>bs){bs=s;best=e;}}}}if(best){var b2=best.scrollTop;best.scrollBy(0,d*best.clientHeight*0.7);if(best.scrollTop!==b2)return "box";}return "none";})()');
    return moved === 'none' ? 'Nothing more to scroll that way.' : 'Scrolled ' + dir + '.';
  }
  async navigate(url) { try { await this.wc.loadURL(url); } catch (e) { if (!/ERR_ABORTED/.test(String(e && e.message))) return 'Could not open that page.'; } return 'Opened.'; }
  async back() { if (this.wc.navigationHistory.canGoBack()) { this.wc.navigationHistory.goBack(); return 'Went back.'; } return 'There is no earlier page.'; }
  async wait() { await sleep(2000); return 'Waited.'; }
  // after an action: let the page react, then wait until it has stopped loading (at most 15 s)
  async settle() {
    await sleep(1200);
    const t0 = Date.now();
    while (this.wc.isLoading() && Date.now() - t0 < 15000) await sleep(250);
  }
}
module.exports = { Pane };
