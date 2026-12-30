'use strict';
// Mouse and keyboard for Computer mode on a Mac: the same calls as WinInput, done by a small helper program (native/mac-input.swift).
// The AI writes keys the Windows way ("ctrl+c", "win"); macKeys turns them into what a Mac uses ("cmd+c", Spotlight).
const { spawn } = require('child_process');
const path = require('path');
const { WinInput, parseKeys, cmd } = require('./wininput');

const SAME = { control: 'ctrl', windows: 'cmd', win: 'cmd', command: 'cmd', option: 'alt', return: 'enter', esc: 'escape', del: 'delete' };
function macKeys(combo) {
  parseKeys(combo);   // the same rules and messages as on Windows
  const p = String(combo).toLowerCase().replace(/\s+/g, '').split('+').map(x => SAME[x] || x), j = p.join('+');
  if (j === 'cmd') return 'cmd+space';          // the Start menu -> Spotlight
  if (j === 'alt+f4') return 'cmd+q';
  if (j === 'alt+tab') return 'cmd+tab';
  if (j === 'ctrl+y') return 'cmd+shift+z';     // redo
  const last = p[p.length - 1];
  return p.map(x => (x === 'ctrl' && /^[a-z0-9]$/.test(last) ? 'cmd' : x)).join('+');   // copy, paste, save, find...
}
const helperPath = () => (process.resourcesPath && !process.defaultApp && require('fs').existsSync(path.join(process.resourcesPath, 'mac-input')) ? path.join(process.resourcesPath, 'mac-input') : path.join(__dirname, '..', 'native', 'bin', 'mac-input'));

class MacInput extends WinInput {
  constructor(opts) { super(Object.assign({}, opts, { platform: 'win32', spawn: (opts && opts.spawn) || (() => spawn(helperPath(), [], { stdio: ['pipe', 'pipe', 'pipe'] })) })); }
  async keys(combo) { await this.send('KEYS ' + macKeys(combo)); }
  async trusted() { return (await this.send('TRUSTED')).trim() === 'yes'; }
}
module.exports = { MacInput, macKeys, cmd };
