import Foundation
import CryptoKit
import Compression

/// Where the POS screens are loaded from, and online updates (the same latest.json and .posupdate files as Windows and Android).
/// The screens that came with the app are in the app bundle ("www"). A downloaded update is kept in Application Support/www/current
/// and used while it is newer than the bundled one. The update before it stays in www/previous for "Undo update".
final class WebFiles {
    static let updateURL = "https://raw.githubusercontent.com/atrivedi85/storepos-updates/main/latest.json"

    let bundled: URL = Bundle.main.url(forResource: "www", withExtension: nil) ?? Bundle.main.bundleURL.appendingPathComponent("www")
    let root: URL = {
        let d = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("www")
        try? FileManager.default.createDirectory(at: d, withIntermediateDirectories: true)
        return d
    }()
    var current: URL { root.appendingPathComponent("current") }
    var previous: URL { root.appendingPathComponent("previous") }
    private(set) var useCurrent = false
    private var lastManifest: [String: Any]?

    init() { pick() }

    static func version(in dir: URL) -> String {
        guard let d = try? Data(contentsOf: dir.appendingPathComponent("package.json")),
              let o = try? JSONSerialization.jsonObject(with: d) as? [String: Any] else { return "0" }
        return (o["version"] as? String) ?? "0"
    }
    var bundledVersion: String { WebFiles.version(in: bundled) }
    var webVersion: String { useCurrent ? WebFiles.version(in: current) : bundledVersion }
    var hasPrevious: Bool { FileManager.default.fileExists(atPath: previous.path) || useCurrent }

    func pick() {
        useCurrent = FileManager.default.fileExists(atPath: current.appendingPathComponent("index.html").path)
            && WebFiles.verGt(WebFiles.version(in: current), bundledVersion)
    }

    /// The file for a path asked for by the web view (nil = not found).
    func file(for path: String) -> URL? {
        var p = path.hasPrefix("/") ? String(path.dropFirst()) : path
        if p.isEmpty { p = "index.html" }
        if p.contains("..") { return nil }
        if useCurrent {
            let f = current.appendingPathComponent(p)
            if FileManager.default.fileExists(atPath: f.path) { return f }
        }
        let b = bundled.appendingPathComponent(p)
        return FileManager.default.fileExists(atPath: b.path) ? b : nil
    }

    static func mime(_ p: String) -> String {
        let l = p.lowercased()
        if l.hasSuffix(".html") { return "text/html" }
        if l.hasSuffix(".js") || l.hasSuffix(".mjs") { return "application/javascript" }
        if l.hasSuffix(".css") { return "text/css" }
        if l.hasSuffix(".json") { return "application/json" }
        if l.hasSuffix(".png") { return "image/png" }
        if l.hasSuffix(".svg") { return "image/svg+xml" }
        if l.hasSuffix(".ico") { return "image/x-icon" }
        if l.hasSuffix(".woff2") { return "font/woff2" }
        return "application/octet-stream"
    }

    // MARK: versions
    static func verGt(_ a: String, _ b: String) -> Bool {
        let x = a.split(separator: "."), y = b.split(separator: ".")
        for i in 0..<max(x.count, y.count) {
            let p = i < x.count ? num(x[i]) : 0, q = i < y.count ? num(y[i]) : 0
            if p != q { return p > q }
        }
        return false
    }
    private static func num(_ s: Substring) -> Int { Int(s.filter { $0.isNumber }) ?? 0 }

    // MARK: network
    static func get(_ url: String) async throws -> Data {
        guard let u = URL(string: url) else { throw POSError("Bad address") }
        var r = URLRequest(url: u, cachePolicy: .reloadIgnoringLocalAndRemoteCacheData, timeoutInterval: 60)
        r.setValue("no-cache", forHTTPHeaderField: "Cache-Control")
        let (d, resp) = try await URLSession.shared.data(for: r)
        let code = (resp as? HTTPURLResponse)?.statusCode ?? 0
        if code != 200 { throw POSError("HTTP \(code)") }
        return d
    }
    static func sha256(_ d: Data) -> String { SHA256.hash(data: d).map { String(format: "%02x", $0) }.joined() }

    func updateBase() -> String {
        let u = UserDefaults.standard.string(forKey: "updateUrl") ?? ""
        return u.hasPrefix("https://") ? u : WebFiles.updateURL
    }

    func checkUpdate() async throws -> [String: Any] {
        let base = updateBase()
        let d = try await WebFiles.get(base + "?t=\(Int(Date().timeIntervalSince1970 * 1000))")
        guard var m = try JSONSerialization.jsonObject(with: d) as? [String: Any], let v = m["version"] as? String, m["url"] != nil else { throw POSError("not a Store POS update list") }
        m["base"] = base
        if WebFiles.verGt(v, webVersion) { lastManifest = m; return ["ok": true, "available": m] }
        return ["ok": true, "available": NSNull()]
    }

    /// Downloads, checks (sha256 of the file and of every file inside) and installs an update. `beforeSwap` runs just before
    /// the new files go live (used to keep a copy of the database).
    func downloadUpdate(beforeSwap: () -> Void) async throws -> [String: Any] {
        if lastManifest == nil { _ = try await checkUpdate() }
        guard let m = lastManifest, let base = m["base"] as? String, let rel = m["url"] as? String,
              let full = URL(string: rel, relativeTo: URL(string: base))?.absoluteString else { return ["ok": false, "error": "You already have the latest version"] }
        let raw = try await WebFiles.get(full + "?t=\(Int(Date().timeIntervalSince1970 * 1000))")
        if let want = m["sha256"] as? String, !want.isEmpty, want.lowercased() != WebFiles.sha256(raw) { throw POSError("Download was damaged — try again") }
        let plain = try gunzip(raw)
        guard let u = try JSONSerialization.jsonObject(with: plain) as? [String: Any], (u["format"] as? String) == "storepos-update",
              let files = u["files"] as? [String: Any], let ver = u["version"] as? String else { throw POSError("That is not a Store POS update file") }
        if !WebFiles.verGt(ver, webVersion) { throw POSError("You already have version \(webVersion)") }
        if files["index.html"] == nil { throw POSError("The update file is incomplete") }
        let fm = FileManager.default
        let next = root.appendingPathComponent("next")
        try? fm.removeItem(at: next)
        try fm.createDirectory(at: next, withIntermediateDirectories: true)
        for (name, val) in files {
            if name.contains("..") || name.hasPrefix("/") { throw POSError("Bad file name in update") }
            if name == "main.js" || name == "preload.js" || name.hasSuffix(".ico") || name.hasPrefix("first-run") { continue } // Windows-only files
            guard let f = val as? [String: Any], let b64 = f["b64"] as? String, let b = Data(base64Encoded: b64, options: .ignoreUnknownCharacters) else { throw POSError("The update file is damaged (\(name))") }
            if ((f["sha256"] as? String) ?? "").lowercased() != WebFiles.sha256(b) { throw POSError("The update file is damaged (\(name))") }
            let out = next.appendingPathComponent(name)
            try fm.createDirectory(at: out.deletingLastPathComponent(), withIntermediateDirectories: true)
            try b.write(to: out)
        }
        // files an update does not carry (lib/...) come from the version in use
        for n in ["lib/pdf.js", "lib/pdf.worker.js", "android-shim.js", "icon.png"] {
            let t = next.appendingPathComponent(n)
            if fm.fileExists(atPath: t.path) { continue }
            let from = (useCurrent && fm.fileExists(atPath: current.appendingPathComponent(n).path)) ? current.appendingPathComponent(n) : bundled.appendingPathComponent(n)
            if fm.fileExists(atPath: from.path) {
                try fm.createDirectory(at: t.deletingLastPathComponent(), withIntermediateDirectories: true)
                try fm.copyItem(at: from, to: t)
            }
        }
        beforeSwap()
        try? fm.removeItem(at: previous)
        if fm.fileExists(atPath: current.path) { try fm.moveItem(at: current, to: previous) }
        try fm.moveItem(at: next, to: current)
        pick()
        return ["ok": true, "version": ver]
    }

    func undoUpdate() throws -> [String: Any] {
        let fm = FileManager.default
        let gone = root.appendingPathComponent("removed")
        try? fm.removeItem(at: gone)
        if fm.fileExists(atPath: current.path) { try fm.moveItem(at: current, to: gone) }
        if fm.fileExists(atPath: previous.path) { try fm.moveItem(at: previous, to: current) }
        pick()
        return ["ok": true]
    }

    // MARK: gzip (.posupdate files are gzip)
    func gunzip(_ d: Data) throws -> Data {
        let b = [UInt8](d)
        guard b.count > 18, b[0] == 0x1f, b[1] == 0x8b, b[2] == 8 else { throw POSError("That is not a Store POS update file") }
        let flg = b[3]
        var i = 10
        if flg & 4 != 0 { let xlen = Int(b[i]) | Int(b[i + 1]) << 8; i += 2 + xlen }
        if flg & 8 != 0 { while i < b.count && b[i] != 0 { i += 1 }; i += 1 }
        if flg & 16 != 0 { while i < b.count && b[i] != 0 { i += 1 }; i += 1 }
        if flg & 2 != 0 { i += 2 }
        guard i < b.count - 8 else { throw POSError("The update file is damaged") }
        let deflated = Data(b[i..<(b.count - 8)])
        return try inflateRaw(deflated)
    }

    private func inflateRaw(_ input: Data) throws -> Data {
        var out = Data()
        let bufSize = 1 << 16
        let dst = UnsafeMutablePointer<UInt8>.allocate(capacity: bufSize)
        defer { dst.deallocate() }
        var stream = compression_stream(dst_ptr: dst, dst_size: 0, src_ptr: UnsafePointer(dst), src_size: 0, state: nil)
        guard compression_stream_init(&stream, COMPRESSION_STREAM_DECODE, COMPRESSION_ZLIB) == COMPRESSION_STATUS_OK else { throw POSError("Could not unpack the update") }
        defer { compression_stream_destroy(&stream) }
        try input.withUnsafeBytes { (raw: UnsafeRawBufferPointer) in
            guard let src = raw.bindMemory(to: UInt8.self).baseAddress else { return }
            stream.src_ptr = src
            stream.src_size = input.count
            while true {
                stream.dst_ptr = dst
                stream.dst_size = bufSize
                let st = compression_stream_process(&stream, Int32(COMPRESSION_STREAM_FINALIZE.rawValue))
                out.append(dst, count: bufSize - stream.dst_size)
                if st == COMPRESSION_STATUS_END { break }
                if st != COMPRESSION_STATUS_OK { throw POSError("Could not unpack the update") }
            }
        }
        return out
    }
}

struct POSError: LocalizedError {
    let message: String
    init(_ m: String) { message = m }
    var errorDescription: String? { message }
}
