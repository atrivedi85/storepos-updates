'use strict';
// Mouse and keyboard for Computer mode, with no native npm module: ONE hidden PowerShell process stays open and gets one command per line.
// Inside it a small C# class calls Windows (user32 SetCursorPos / SendInput). Answers come back as lines: "OK ..." or "ERR ...".
// The line commands (built by the functions below, so they can be tested on any computer):
//   MOVE x y | CLICK left|right count x y | WHEEL x y delta | TEXT <base64 of the words> | KEYS vk,vk,... | POS | FOCUS | WINDOWS | QUIT
const { spawn } = require('child_process');

const VK = { ctrl: 0x11, control: 0x11, alt: 0x12, shift: 0x10, win: 0x5B, windows: 0x5B, cmd: 0x5B, command: 0x5B, option: 0x12, enter: 0x0D, return: 0x0D, tab: 0x09, escape: 0x1B, esc: 0x1B, backspace: 0x08,
  delete: 0x2E, del: 0x2E, space: 0x20, up: 0x26, down: 0x28, left: 0x25, right: 0x27, home: 0x24, end: 0x23, pageup: 0x21, pagedown: 0x22 };
const MODS = new Set(['ctrl', 'control', 'alt', 'shift', 'win', 'windows', 'cmd', 'command', 'option']);

// "Ctrl + S" -> [0x11, 0x53]. Throws a plain message for a key it does not know.
function parseKeys(combo) {
  const joined = String(combo || '').toLowerCase().replace(/\s+/g, '');
  if (/^\+|\+$|\+\+/.test(joined)) throw new Error('That key combination is not allowed.');
  const parts = joined.split('+').filter(Boolean);
  if (!parts.length || parts.length > 4) throw new Error('That key combination is not allowed.');
  const out = [];
  parts.forEach((p, i) => {
    let vk;
    if (VK[p] !== undefined) vk = VK[p];
    else if (/^[a-z]$/.test(p)) vk = p.toUpperCase().charCodeAt(0);
    else if (/^[0-9]$/.test(p)) vk = p.charCodeAt(0);
    else if (/^f([1-9]|1[0-2])$/.test(p)) vk = 0x70 + Number(p.slice(1)) - 1;
    else throw new Error('The key "' + p + '" is not allowed.');
    if (i < parts.length - 1 && !MODS.has(p)) throw new Error('Only Ctrl, Alt, Shift or Win can come before the last key.');
    out.push(vk);
  });
  return out;
}
// Normalized 0-1000 on the screenshot -> real pixels of the primary screen (width and height are REAL pixels: size in points times scaleFactor).
function toPixels(nx, ny, w, h) {
  const cl = (v, max) => Math.max(0, Math.min(max - 1, Math.round(v / 1000 * (max - 1))));
  if (!Number.isFinite(nx) || !Number.isFinite(ny)) throw new Error('The position is not a number.');
  return { x: cl(nx, w), y: cl(ny, h) };
}
const int = v => { const n = Math.round(Number(v)); if (!Number.isFinite(n) || Math.abs(n) > 100000) throw new Error('Bad number.'); return n; };
const cmd = {
  move: (x, y) => 'MOVE ' + int(x) + ' ' + int(y),
  click: (x, y, button, count) => 'CLICK ' + (button === 'right' ? 'right' : 'left') + ' ' + (count === 2 ? 2 : 1) + ' ' + int(x) + ' ' + int(y),
  wheel: (x, y, delta) => 'WHEEL ' + int(x) + ' ' + int(y) + ' ' + int(delta),
  text: s => 'TEXT ' + Buffer.from(String(s == null ? '' : s), 'utf8').toString('base64'),
  keys: combo => 'KEYS ' + parseKeys(combo).join(','),
};

const CSHARP = String.raw`
using System; using System.Runtime.InteropServices; using System.Text; using System.Threading;
public static class TaiInput {
  [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] static extern bool GetCursorPos(out POINT p);
  [DllImport("user32.dll", SetLastError=true)] static extern uint SendInput(uint n, INPUT[] inputs, int size);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder sb, int max);
  [StructLayout(LayoutKind.Sequential)] struct POINT { public int X, Y; }
  [StructLayout(LayoutKind.Sequential)] struct MOUSEINPUT { public int dx, dy; public uint mouseData, dwFlags, time; public IntPtr dwExtraInfo; }
  [StructLayout(LayoutKind.Sequential)] struct KEYBDINPUT { public ushort wVk, wScan; public uint dwFlags, time; public IntPtr dwExtraInfo; }
  [StructLayout(LayoutKind.Explicit)] struct INPUTUNION { [FieldOffset(0)] public MOUSEINPUT mi; [FieldOffset(0)] public KEYBDINPUT ki; }
  [StructLayout(LayoutKind.Sequential)] struct INPUT { public uint type; public INPUTUNION u; }
  static TaiInput() { SetProcessDPIAware(); }
  static void Mouse(uint flags, uint data) { INPUT[] a = new INPUT[1]; a[0].type = 0; a[0].u.mi.dwFlags = flags; a[0].u.mi.mouseData = data; Send(a); }
  static void Send(INPUT[] a) { if (SendInput((uint)a.Length, a, Marshal.SizeOf(typeof(INPUT))) == 0) throw new Exception("Windows did not accept the input (a program with higher rights may be in front)."); }
  static void Key(ushort vk, ushort scan, uint flags) { INPUT[] a = new INPUT[1]; a[0].type = 1; a[0].u.ki.wVk = vk; a[0].u.ki.wScan = scan; a[0].u.ki.dwFlags = flags; Send(a); }
  static bool Ext(int vk) { return vk == 0x26 || vk == 0x28 || vk == 0x25 || vk == 0x27 || vk == 0x24 || vk == 0x23 || vk == 0x21 || vk == 0x22 || vk == 0x2E || vk == 0x5B; }
  public static string Run(string line) {
    string[] p = line.Trim().Split(' ');
    switch (p[0]) {
      case "MOVE": SetCursorPos(int.Parse(p[1]), int.Parse(p[2])); return "";
      case "CLICK": {
        bool right = p[1] == "right"; int n = int.Parse(p[2]);
        SetCursorPos(int.Parse(p[3]), int.Parse(p[4])); Thread.Sleep(60);
        for (int i = 0; i < n; i++) { Mouse(right ? 8u : 2u, 0); Thread.Sleep(30); Mouse(right ? 16u : 4u, 0); Thread.Sleep(60); }
        return "";
      }
      case "WHEEL": SetCursorPos(int.Parse(p[1]), int.Parse(p[2])); Thread.Sleep(40); Mouse(0x800, unchecked((uint)int.Parse(p[3]))); return "";
      case "TEXT": {
        string s = Encoding.UTF8.GetString(Convert.FromBase64String(p.Length > 1 ? p[1] : ""));
        foreach (char c in s) {
          if (c == '\r') continue;
          if (c == '\n') { Key(0x0D, 0, 0); Key(0x0D, 0, 2); }
          else { Key(0, (ushort)c, 4); Key(0, (ushort)c, 6); }
          Thread.Sleep(8);
        }
        return "";
      }
      case "KEYS": {
        string[] v = p[1].Split(',');
        for (int i = 0; i < v.Length; i++) { int k = int.Parse(v[i]); Key((ushort)k, 0, Ext(k) ? 1u : 0u); Thread.Sleep(15); }
        for (int i = v.Length - 1; i >= 0; i--) { int k = int.Parse(v[i]); Key((ushort)k, 0, (Ext(k) ? 1u : 0u) | 2u); Thread.Sleep(15); }
        return "";
      }
      case "POS": { POINT pt; GetCursorPos(out pt); return pt.X + " " + pt.Y; }
      case "FOCUS": { StringBuilder sb = new StringBuilder(300); GetWindowText(GetForegroundWindow(), sb, 300); return Convert.ToBase64String(Encoding.UTF8.GetBytes(sb.ToString())); }
      default: throw new Exception("Unknown command");
    }
  }
}`;
// The PowerShell program: builds the class, says READY, then answers one line at a time. WINDOWS lists the titles of open windows (Get-Process).
const PS_SCRIPT = [
  "$ErrorActionPreference = 'Stop'",
  "[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)",
  "Add-Type -TypeDefinition @'", CSHARP.trim(), "'@",
  "[Console]::Out.WriteLine('READY'); [Console]::Out.Flush()",
  "while (($l = [Console]::In.ReadLine()) -ne $null) {",
  "  try {",
  "    if ($l.Trim() -eq 'QUIT') { break }",
  "    elseif ($l.Trim() -eq 'WINDOWS') { $t = @(Get-Process | Where-Object { $_.MainWindowTitle } | ForEach-Object { $_.MainWindowTitle }); $r = ConvertTo-Json -Compress -InputObject $t }",
  "    else { $r = [TaiInput]::Run($l) }",
  "    [Console]::Out.WriteLine('OK ' + $r)",
  "  } catch { [Console]::Out.WriteLine('ERR ' + ($_.Exception.Message -replace '[\\r\\n]+', ' ')) }",
  "  [Console]::Out.Flush()",
  "}",
].join('\n');

class WinInput {
  // opts.platform / opts.spawn can be replaced in tests
  constructor(opts) {
    opts = opts || {};
    this.platform = opts.platform || process.platform; this.spawnFn = opts.spawn || spawn;
    this.proc = null; this.queue = []; this.buf = ''; this.ready = null; this.closed = false;
  }
  start() {
    if (this.platform !== 'win32') return Promise.reject(new Error('Computer mode works on Windows only.'));
    if (this.ready) return this.ready;
    this.ready = new Promise((resolve, reject) => {
      const enc = Buffer.from(PS_SCRIPT, 'utf16le').toString('base64');
      let p;
      try { p = this.spawnFn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', enc], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] }); }
      catch (e) { return reject(new Error('Could not start the helper that moves the mouse (PowerShell).')); }
      this.proc = p; let up = false;
      const timer = setTimeout(() => { if (!up) { reject(new Error('The helper that moves the mouse did not start in time.')); this.close(); } }, 30000);
      p.stdout.setEncoding('utf8');
      p.stdout.on('data', d => {
        this.buf += d; let i;
        while ((i = this.buf.indexOf('\n')) >= 0) {
          const line = this.buf.slice(0, i).replace(/^\uFEFF/, '').replace(/\r$/, ''); this.buf = this.buf.slice(i + 1);
          if (!up) { if (line === 'READY') { up = true; clearTimeout(timer); resolve(); } continue; }
          const w = this.queue.shift(); if (!w) continue;
          if (line.startsWith('OK')) w.resolve(line.slice(3)); else w.reject(new Error(line.replace(/^ERR\s*/, '') || 'The mouse and keyboard helper failed.'));
        }
      });
      if (p.stderr) p.stderr.on('data', () => { /* ignored */ });
      const gone = () => { clearTimeout(timer); if (!up) reject(new Error('The helper that moves the mouse stopped.')); const q = this.queue.splice(0); q.forEach(w => w.reject(new Error('The mouse and keyboard helper stopped.'))); this.proc = null; this.ready = null; };
      p.on('exit', gone); p.on('error', gone);
    });
    return this.ready;
  }
  async send(line) {
    await this.start();
    return new Promise((resolve, reject) => { this.queue.push({ resolve, reject }); this.proc.stdin.write(line + '\n'); });
  }
  async move(x, y) { await this.send(cmd.move(x, y)); }
  async click(x, y, button, count) { await this.send(cmd.click(x, y, button, count)); }
  async wheel(x, y, delta) { await this.send(cmd.wheel(x, y, delta)); }
  async type(text) { if (text) await this.send(cmd.text(text)); }
  async keys(combo) { await this.send(cmd.keys(combo)); }
  async cursor() { const r = (await this.send('POS')).split(' '); return { x: Number(r[0]), y: Number(r[1]) }; }
  async focused() { try { return Buffer.from(await this.send('FOCUS'), 'base64').toString('utf8'); } catch (e) { return ''; } }
  async windows() { try { const a = JSON.parse(await this.send('WINDOWS')); return (Array.isArray(a) ? a : [a]).map(x => String(x)).filter(Boolean); } catch (e) { return []; } }
  close() { this.closed = true; try { if (this.proc) { this.proc.stdin.write('QUIT\n'); this.proc.stdin.end(); setTimeout(() => { try { this.proc && this.proc.kill(); } catch (e) { /* gone */ } }, 500).unref(); } } catch (e) { /* gone */ } this.ready = null; }
}
module.exports = { WinInput, parseKeys, toPixels, cmd, VK, PS_SCRIPT, CSHARP };
