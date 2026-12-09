import Foundation
import SQLite3

/// The register's own SQLite database (same tables the Windows app uses; android-shim.js creates them).
/// Calls come from the web page through the bridge with SQL text and a JSON array of values; answers are JSON text,
/// exactly like the Android app (`{"rows":[...]}`, `{"ok":true}` or `{"ok":false,"error":"..."}`).
final class POSDatabase {
    private var db: OpaquePointer?
    private var cache: [String: OpaquePointer] = [:]
    private let SQLITE_TRANSIENT = unsafeBitCast(-1, to: sqlite3_destructor_type.self)

    static var fileURL: URL {
        let dir = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        return dir.appendingPathComponent("pos.db")
    }

    init() { open() }

    func open() {
        if sqlite3_open(POSDatabase.fileURL.path, &db) != SQLITE_OK { db = nil; return }
        sqlite3_exec(db, "PRAGMA journal_mode=WAL", nil, nil, nil)
        sqlite3_busy_timeout(db, 5000)
    }

    func close() {
        for (_, s) in cache { sqlite3_finalize(s) }
        cache.removeAll()
        if let d = db { sqlite3_close(d) }
        db = nil
    }

    private var lastError: String { db.map { String(cString: sqlite3_errmsg($0)) } ?? "The database is not open" }

    private static func err(_ msg: String) -> String { json(["ok": false, "error": msg]) }
    static func json(_ o: Any) -> String {
        guard let d = try? JSONSerialization.data(withJSONObject: o, options: [.fragmentsAllowed]), let s = String(data: d, encoding: .utf8) else { return "{\"ok\":false,\"error\":\"error\"}" }
        return s
    }

    private func params(_ text: String?) -> [Any] {
        guard let t = text, !t.isEmpty, let d = t.data(using: .utf8), let a = try? JSONSerialization.jsonObject(with: d) as? [Any] else { return [] }
        return a
    }

    private func bind(_ s: OpaquePointer, _ values: [Any]) {
        for (i, v) in values.enumerated() {
            let k = Int32(i + 1)
            switch v {
            case is NSNull: sqlite3_bind_null(s, k)
            case let n as NSNumber:
                if CFGetTypeID(n) == CFBooleanGetTypeID() { sqlite3_bind_int64(s, k, n.boolValue ? 1 : 0) }
                else if CFNumberIsFloatType(n) {
                    let d = n.doubleValue
                    if d == d.rounded(), abs(d) < 9e15 { sqlite3_bind_int64(s, k, Int64(d)) } else { sqlite3_bind_double(s, k, d) }
                } else { sqlite3_bind_int64(s, k, n.int64Value) }
            case let str as String: sqlite3_bind_text(s, k, str, -1, SQLITE_TRANSIENT)
            default: sqlite3_bind_text(s, k, "\(v)", -1, SQLITE_TRANSIENT)
            }
        }
    }

    private func prepared(_ sql: String) -> OpaquePointer? {
        if let s = cache[sql] { sqlite3_reset(s); sqlite3_clear_bindings(s); return s }
        var s: OpaquePointer?
        guard sqlite3_prepare_v2(db, sql, -1, &s, nil) == SQLITE_OK, let st = s else { return nil }
        cache[sql] = st
        return st
    }

    /// SELECT: every row as an object, columns by name (numbers stay numbers, blobs become base64 like Android).
    func query(_ sql: String, _ p: String?) -> String {
        guard db != nil else { return POSDatabase.err(lastError) }
        var s: OpaquePointer?
        guard sqlite3_prepare_v2(db, sql, -1, &s, nil) == SQLITE_OK, let st = s else { return POSDatabase.err(lastError) }
        defer { sqlite3_finalize(st) }
        bind(st, params(p))
        var rows: [[String: Any]] = []
        let n = sqlite3_column_count(st)
        while true {
            let rc = sqlite3_step(st)
            if rc == SQLITE_DONE { break }
            if rc != SQLITE_ROW { return POSDatabase.err(lastError) }
            var r: [String: Any] = [:]
            for i in 0..<n {
                let name = String(cString: sqlite3_column_name(st, i))
                switch sqlite3_column_type(st, i) {
                case SQLITE_NULL: r[name] = NSNull()
                case SQLITE_INTEGER: r[name] = sqlite3_column_int64(st, i)
                case SQLITE_FLOAT: r[name] = sqlite3_column_double(st, i)
                case SQLITE_BLOB:
                    let len = Int(sqlite3_column_bytes(st, i))
                    if let b = sqlite3_column_blob(st, i) { r[name] = Data(bytes: b, count: len).base64EncodedString() } else { r[name] = "" }
                default: r[name] = sqlite3_column_text(st, i).map { String(cString: $0) } ?? ""
                }
            }
            rows.append(r)
        }
        return POSDatabase.json(["rows": rows])
    }

    private func run(_ sql: String, _ values: [Any]) -> String? {
        guard let s = prepared(sql) else { return lastError }
        bind(s, values)
        let rc = sqlite3_step(s)
        sqlite3_reset(s)
        return (rc == SQLITE_DONE || rc == SQLITE_ROW) ? nil : lastError
    }

    func exec(_ sql: String, _ p: String?) -> String {
        guard db != nil else { return POSDatabase.err(lastError) }
        if let e = run(sql, params(p)) { return POSDatabase.err(e) }
        return "{\"ok\":true}"
    }

    /// A list of [sql, [values]] done in one transaction (all or nothing).
    func execBatch(_ jsonText: String) -> String {
        guard db != nil else { return POSDatabase.err(lastError) }
        guard let d = jsonText.data(using: .utf8), let list = try? JSONSerialization.jsonObject(with: d) as? [[Any]] else { return POSDatabase.err("Bad batch") }
        sqlite3_exec(db, "BEGIN", nil, nil, nil)
        for item in list {
            guard let sql = item.first as? String else { continue }
            let vals = item.count > 1 ? (item[1] as? [Any] ?? []) : []
            if let e = run(sql, vals) { sqlite3_exec(db, "ROLLBACK", nil, nil, nil); return POSDatabase.err(e) }
        }
        if sqlite3_exec(db, "COMMIT", nil, nil, nil) != SQLITE_OK { let e = lastError; sqlite3_exec(db, "ROLLBACK", nil, nil, nil); return POSDatabase.err(e) }
        return "{\"ok\":true}"
    }

    /// The whole database as one file (WAL written back first).
    func fileBytes() throws -> Data {
        sqlite3_exec(db, "PRAGMA wal_checkpoint(FULL)", nil, nil, nil)
        return try Data(contentsOf: POSDatabase.fileURL)
    }

    /// Keeps the last 10 automatic copies (before an update or a restore) inside the app.
    @discardableResult
    func backup(tag: String) -> Bool {
        do {
            let dir = POSDatabase.fileURL.deletingLastPathComponent().appendingPathComponent("backups")
            try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
            let f = DateFormatter(); f.locale = Locale(identifier: "en_US_POSIX"); f.dateFormat = "yyyyMMdd-HHmmss"
            try fileBytes().write(to: dir.appendingPathComponent("pos-\(tag)-\(f.string(from: Date())).db"))
            let all = (try? FileManager.default.contentsOfDirectory(atPath: dir.path).sorted()) ?? []
            if all.count > 10 { for n in all.prefix(all.count - 10) { try? FileManager.default.removeItem(at: dir.appendingPathComponent(n)) } }
            return true
        } catch { return false }
    }

    /// Puts a backup file in place of the database (a copy of the current one is kept first).
    func replace(with data: Data) throws {
        backup(tag: "before-restore")
        close()
        let f = POSDatabase.fileURL
        try? FileManager.default.removeItem(atPath: f.path + "-wal")
        try? FileManager.default.removeItem(atPath: f.path + "-shm")
        try data.write(to: f, options: .atomic)
        open()
    }
}
