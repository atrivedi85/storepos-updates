// Mouse and keyboard for Computer mode on a Mac. The app keeps ONE copy of this open and sends one command per line; answers are "OK ..." or
// "ERR ...". Same line commands as the Windows helper (lib/wininput.js), except KEYS, which here gets names: "KEYS cmd+shift+s".
// Positions are REAL pixels of the main screen (points times the screen scale), as in lib/screen.js. Needs "Accessibility" allowed for TrivediAI.
import AppKit

func scale() -> CGFloat { NSScreen.screens.first?.backingScaleFactor ?? 1 }
func point(_ x: String, _ y: String) -> CGPoint? {
  guard let a = Double(x), let b = Double(y) else { return nil }
  return CGPoint(x: a / scale(), y: b / scale())
}
let source = CGEventSource(stateID: .hidSystemState)
func post(_ e: CGEvent?) { e?.post(tap: .cghidEventTap) }
func mouse(_ t: CGEventType, _ p: CGPoint, _ b: CGMouseButton = .left, _ n: Int64 = 1) {
  let e = CGEvent(mouseEventSource: source, mouseType: t, mouseCursorPosition: p, mouseButton: b)
  e?.flags = []; e?.setIntegerValueField(.mouseEventClickState, value: n); post(e)
}
let codes: [String: CGKeyCode] = [
  "a": 0, "s": 1, "d": 2, "f": 3, "h": 4, "g": 5, "z": 6, "x": 7, "c": 8, "v": 9, "b": 11, "q": 12, "w": 13, "e": 14, "r": 15, "y": 16, "t": 17,
  "1": 18, "2": 19, "3": 20, "4": 21, "6": 22, "5": 23, "9": 25, "7": 26, "8": 28, "0": 29, "o": 31, "u": 32, "i": 34, "p": 35, "l": 37, "j": 38, "k": 40, "n": 45, "m": 46,
  "enter": 36, "tab": 48, "space": 49, "backspace": 51, "escape": 53, "delete": 117, "home": 115, "end": 119, "pageup": 116, "pagedown": 121,
  "left": 123, "right": 124, "down": 125, "up": 126,
  "f1": 122, "f2": 120, "f3": 99, "f4": 118, "f5": 96, "f6": 97, "f7": 98, "f8": 100, "f9": 101, "f10": 109, "f11": 103, "f12": 111]
let mods: [String: (CGEventFlags, CGKeyCode)] = ["cmd": (.maskCommand, 55), "shift": (.maskShift, 56), "alt": (.maskAlternate, 58), "ctrl": (.maskControl, 59)]
func key(_ code: CGKeyCode, _ down: Bool, _ flags: CGEventFlags) {
  let e = CGEvent(keyboardEventSource: source, virtualKey: code, keyDown: down); e?.flags = flags; post(e); usleep(12000)
}
func keys(_ combo: String) -> String {
  var flags: CGEventFlags = [], held: [CGKeyCode] = [], main: CGKeyCode? = nil
  for p in combo.split(separator: "+").map(String.init) {
    if let m = mods[p] { flags.insert(m.0); held.append(m.1) } else if let c = codes[p] { main = c } else { return "ERR The key \"\(p)\" is not allowed." }
  }
  var on: CGEventFlags = []
  for c in held { if let m = mods.values.first(where: { $0.1 == c }) { on.insert(m.0) }; key(c, true, on) }
  if let c = main { key(c, true, flags); key(c, false, flags) }
  for c in held.reversed() { if let m = mods.values.first(where: { $0.1 == c }) { on.remove(m.0) }; key(c, false, on) }
  return "OK"
}
func type(_ s: String) {
  for ch in s {
    if ch == "\n" || ch == "\r\n" { key(36, true, []); key(36, false, []); continue }
    if ch == "\t" { key(48, true, []); key(48, false, []); continue }
    let u = Array(String(ch).utf16)
    for down in [true, false] {
      let e = CGEvent(keyboardEventSource: source, virtualKey: 0, keyDown: down); e?.flags = []
      e?.keyboardSetUnicodeString(stringLength: u.count, unicodeString: u); post(e); usleep(4000)
    }
  }
}
// Names of the programs with a window on the screen, the front one first.
func windowOwners() -> [String] {
  let list = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] ?? []
  var out: [String] = []
  for w in list where (w[kCGWindowLayer as String] as? Int) == 0 {
    guard let n = w[kCGWindowOwnerName as String] as? String else { continue }
    let t = (w[kCGWindowName as String] as? String) ?? "", s = t.isEmpty || t == n ? n : n + ": " + t
    if !out.contains(s) { out.append(s) }
  }
  return out
}
func answer(_ line: String) -> String {
  let a = line.split(separator: " ").map(String.init)
  switch a.first ?? "" {
  case "MOVE":
    guard a.count == 3, let p = point(a[1], a[2]) else { return "ERR Bad number." }
    mouse(.mouseMoved, p); return "OK"
  case "CLICK":
    guard a.count == 5, let p = point(a[3], a[4]) else { return "ERR Bad number." }
    let right = a[1] == "right", n = a[2] == "2" ? 2 : 1
    mouse(.mouseMoved, p); usleep(60000)
    for i in 1...n {
      mouse(right ? .rightMouseDown : .leftMouseDown, p, right ? .right : .left, Int64(i)); usleep(30000)
      mouse(right ? .rightMouseUp : .leftMouseUp, p, right ? .right : .left, Int64(i)); usleep(60000)
    }
    return "OK"
  case "WHEEL":
    guard a.count == 4, let p = point(a[1], a[2]), let d = Int32(a[3]) else { return "ERR Bad number." }
    mouse(.mouseMoved, p); usleep(60000)
    let one: Int32 = d > 0 ? 3 : -3
    for _ in 0..<max(1, min(10, abs(d) / 120)) { post(CGEvent(scrollWheelEvent2Source: source, units: .line, wheelCount: 1, wheel1: one, wheel2: 0, wheel3: 0)); usleep(30000) }
    return "OK"
  case "TEXT":
    guard a.count == 2, let d = Data(base64Encoded: a[1]), let s = String(data: d, encoding: .utf8) else { return "ERR Bad words." }
    type(s); return "OK"
  case "KEYS": return a.count == 2 ? keys(a[1]) : "ERR No key."
  case "POS":
    let p = CGEvent(source: nil)?.location ?? .zero
    return "OK \(Int((p.x * scale()).rounded())) \(Int((p.y * scale()).rounded()))"
  case "TRUSTED": return AXIsProcessTrusted() ? "OK yes" : "OK no"
  case "FOCUS": return "OK " + Data((NSWorkspace.shared.frontmostApplication?.localizedName ?? "").utf8).base64EncodedString()
  case "WINDOWS":
    let d = (try? JSONSerialization.data(withJSONObject: windowOwners())) ?? Data("[]".utf8)
    return "OK " + (String(data: d, encoding: .utf8) ?? "[]")
  default: return "ERR Unknown command."
  }
}
setvbuf(stdout, nil, _IOLBF, 0)
print("READY")
while let line = readLine() {
  if line == "QUIT" { break }
  RunLoop.current.run(until: Date())   // keeps "which program is in front" up to date
  print(answer(line))
}
