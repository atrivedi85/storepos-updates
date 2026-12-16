// TrivediAI Ad Maker: draws one caption (any language, Gujarati and Hindi included) as a see-through PNG the size of the
// video, using macOS's own text engine (Core Text), so letters are shaped correctly. Built on the Mac by the set-up file:
//   swiftc -O caption.swift -o ~/TrivediHome/bin/caption
// Use: caption --text "Una → Junagadh" --width 1080 --height 1920 --out cap1.png
//      caption --end 1 --text NAME --line2 ADDRESS --line3 WEBSITE --phone PHONE [--logo logo.png] --width W --height H --out end.png
import Foundation
import CoreGraphics
import CoreText
import ImageIO
import UniformTypeIdentifiers

var args = [String: String]()
var i = 1
let a = CommandLine.arguments
while i < a.count - 1 { if a[i].hasPrefix("--") { args[String(a[i].dropFirst(2))] = a[i + 1]; i += 2 } else { i += 1 } }
guard let text = args["text"] ?? (args["end"] != nil ? "" : nil), let w = Int(args["width"] ?? ""), let h = Int(args["height"] ?? ""), let out = args["out"], w > 0, h > 0 else {
  FileHandle.standardError.write("use: caption --text T --width W --height H --out file.png\n".data(using: .utf8)!); exit(2)
}
let cs = CGColorSpaceCreateDeviceRGB()

// Text in a box, centred, wrapped; Core Text picks a Gujarati / Hindi font by itself when needed.
func drawText(_ c: CGContext, _ t: String, size: CGFloat, bold: Bool, color: CGColor, rect: CGRect) {
  if t.isEmpty { return }
  let f = CTFontCreateWithName((bold ? "HelveticaNeue-Bold" : "HelveticaNeue") as CFString, size, nil)
  var al = CTTextAlignment.center
  let ps = withUnsafePointer(to: &al) { p in CTParagraphStyleCreate([CTParagraphStyleSetting(spec: .alignment, valueSize: MemoryLayout<CTTextAlignment>.size, value: p)], 1) }
  let at: [NSAttributedString.Key: Any] = [NSAttributedString.Key(kCTFontAttributeName as String): f, NSAttributedString.Key(kCTForegroundColorAttributeName as String): color, NSAttributedString.Key(kCTParagraphStyleAttributeName as String): ps]
  let fs = CTFramesetterCreateWithAttributedString(NSAttributedString(string: t, attributes: at))
  let fit = CTFramesetterSuggestFrameSizeWithConstraints(fs, CFRange(location: 0, length: 0), nil, CGSize(width: rect.width, height: rect.height), nil)
  let r = CGRect(x: rect.minX, y: rect.minY + (rect.height - fit.height) / 2, width: rect.width, height: fit.height + 1)
  CTFrameDraw(CTFramesetterCreateFrame(fs, CFRange(location: 0, length: 0), CGPath(rect: r, transform: nil), nil), c)
}

// Ending card mode (--end 1): white card, logo on top, name, address, website, phone on an orange band (like FlyFast's).
if args["end"] != nil {
  guard let c = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: 0, space: cs, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { exit(3) }
  let W = CGFloat(w), H = CGFloat(h), side = min(W, H)
  c.setFillColor(CGColor(red: 1, green: 1, blue: 1, alpha: 1)); c.fill(CGRect(x: 0, y: 0, width: W, height: H))
  var top = H * 0.92
  if let lp = args["logo"], let src = CGImageSourceCreateWithURL(URL(fileURLWithPath: lp) as CFURL, nil), let img = CGImageSourceCreateImageAtIndex(src, 0, nil) {
    let maxW = W * 0.72, maxH = H * 0.22, sc = min(maxW / CGFloat(img.width), maxH / CGFloat(img.height))
    let lw = CGFloat(img.width) * sc, lh = CGFloat(img.height) * sc
    c.draw(img, in: CGRect(x: (W - lw) / 2, y: top - lh, width: lw, height: lh))
    top -= lh + H * 0.04
  }
  let navy = CGColor(red: 0.17, green: 0.16, blue: 0.48, alpha: 1), grey = CGColor(red: 0.25, green: 0.27, blue: 0.33, alpha: 1)
  drawText(c, text, size: side * 0.085, bold: true, color: navy, rect: CGRect(x: W * 0.06, y: top - H * 0.12, width: W * 0.88, height: H * 0.12)); top -= H * 0.13
  drawText(c, args["line2"] ?? "", size: side * 0.048, bold: false, color: grey, rect: CGRect(x: W * 0.08, y: top - H * 0.14, width: W * 0.84, height: H * 0.14)); top -= H * 0.15
  drawText(c, args["line3"] ?? "", size: side * 0.042, bold: false, color: grey, rect: CGRect(x: W * 0.08, y: top - H * 0.06, width: W * 0.84, height: H * 0.06))
  let band = H * 0.2
  c.setFillColor(CGColor(red: 0.95, green: 0.55, blue: 0.16, alpha: 1)); c.fill(CGRect(x: 0, y: 0, width: W, height: band))
  drawText(c, args["phone"] ?? "", size: side * 0.09, bold: true, color: CGColor(red: 1, green: 1, blue: 1, alpha: 1), rect: CGRect(x: W * 0.05, y: 0, width: W * 0.9, height: band))
  guard let img = c.makeImage(), let dest = CGImageDestinationCreateWithURL(URL(fileURLWithPath: out) as CFURL, UTType.png.identifier as CFString, 1, nil) else { exit(4) }
  CGImageDestinationAddImage(dest, img, nil)
  exit(CGImageDestinationFinalize(dest) ? 0 : 5)
}

guard let ctx = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: 0, space: cs, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { exit(3) }
ctx.clear(CGRect(x: 0, y: 0, width: w, height: h))

// Big, bold, white text in a dark rounded band, in the lower third (like the FlyFast examples).
let side = CGFloat(min(w, h))
let size = side * 0.075
let font = CTFontCreateWithName("HelveticaNeue-Bold" as CFString, size, nil)   // Core Text falls back to a Gujarati / Hindi font by itself
var align = CTTextAlignment.center
let para = withUnsafePointer(to: &align) { p in
  CTParagraphStyleCreate([CTParagraphStyleSetting(spec: .alignment, valueSize: MemoryLayout<CTTextAlignment>.size, value: p)], 1)
}
let attrs: [NSAttributedString.Key: Any] = [
  NSAttributedString.Key(kCTFontAttributeName as String): font,
  NSAttributedString.Key(kCTForegroundColorAttributeName as String): CGColor(red: 1, green: 1, blue: 1, alpha: 1),
  NSAttributedString.Key(kCTParagraphStyleAttributeName as String): para,
]
let str = NSAttributedString(string: text, attributes: attrs)
let setter = CTFramesetterCreateWithAttributedString(str)
let maxW = CGFloat(w) * 0.84
let fit = CTFramesetterSuggestFrameSizeWithConstraints(setter, CFRange(location: 0, length: 0), nil, CGSize(width: maxW, height: CGFloat(h) * 0.4), nil)
let padX = size * 0.6, padY = size * 0.4
let boxW = min(CGFloat(w) * 0.92, fit.width + padX * 2), boxH = fit.height + padY * 2
let boxX = (CGFloat(w) - boxW) / 2, boxY = CGFloat(h) * 0.16   // Core Graphics counts from the bottom
ctx.setFillColor(CGColor(red: 0.04, green: 0.06, blue: 0.16, alpha: 0.72))
ctx.addPath(CGPath(roundedRect: CGRect(x: boxX, y: boxY, width: boxW, height: boxH), cornerWidth: size * 0.35, cornerHeight: size * 0.35, transform: nil))
ctx.fillPath()
let frame = CTFramesetterCreateFrame(setter, CFRange(location: 0, length: 0), CGPath(rect: CGRect(x: (CGFloat(w) - fit.width) / 2, y: boxY + padY, width: fit.width + 1, height: fit.height + 1), transform: nil), nil)
CTFrameDraw(frame, ctx)

guard let img = ctx.makeImage(), let dest = CGImageDestinationCreateWithURL(URL(fileURLWithPath: out) as CFURL, UTType.png.identifier as CFString, 1, nil) else { exit(4) }
CGImageDestinationAddImage(dest, img, nil)
exit(CGImageDestinationFinalize(dest) ? 0 : 5)
