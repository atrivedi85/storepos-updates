import Foundation

/// Where backups go: a folder the user picked in the Files app, usually on their NAS (Files → ⋯ → Connect to Server →
/// smb://192.168.1.10). iPhone apps can't use SMB themselves without a big extra library, but the Files app can, and an app
/// may keep writing to a folder the user picked there (a "security-scoped bookmark").
/// The folder layout on the NAS is the same as the Android app's: <picked folder>/<phone name>/media, contacts, backup-log.csv.
final class Destination {
    static let bookmarkKey = "destBookmark"

    static var isSet: Bool { UserDefaults.standard.data(forKey: bookmarkKey) != nil }

    static func save(_ url: URL) throws {
        let ok = url.startAccessingSecurityScopedResource()
        defer { if ok { url.stopAccessingSecurityScopedResource() } }
        let data = try url.bookmarkData(options: [], includingResourceValuesForKeys: nil, relativeTo: nil)
        UserDefaults.standard.set(data, forKey: bookmarkKey)
        UserDefaults.standard.set(url.lastPathComponent, forKey: "destName")
        UserDefaults.standard.set(url.path, forKey: "destPath")
    }

    static func forget() {
        UserDefaults.standard.removeObject(forKey: bookmarkKey)
        UserDefaults.standard.removeObject(forKey: "destName")
        UserDefaults.standard.removeObject(forKey: "destPath")
    }

    static var displayName: String { UserDefaults.standard.string(forKey: "destName") ?? "" }

    /// The picked folder, opened for this run. Call `close()` when done.
    let url: URL
    private let scoped: Bool

    init() throws {
        guard let data = UserDefaults.standard.data(forKey: Destination.bookmarkKey) else { throw PVError("Choose your NAS folder first (Settings tab)") }
        var stale = false
        let u: URL
        do { u = try URL(resolvingBookmarkData: data, options: [], relativeTo: nil, bookmarkDataIsStale: &stale) }
        catch { throw PVError("Can't open the NAS folder. Is the NAS on and the iPhone on your home Wi-Fi? (\(error.localizedDescription))") }
        url = u
        scoped = u.startAccessingSecurityScopedResource()
        if stale { try? Destination.save(u) }
        var isDir: ObjCBool = false
        if !FileManager.default.fileExists(atPath: u.path, isDirectory: &isDir) || !isDir.boolValue {
            close()
            throw PVError("Can't reach the NAS folder \"\(u.lastPathComponent)\". Open the Files app once to reconnect to the server, and check the iPhone is on your home Wi-Fi.")
        }
    }

    func close() { if scoped { url.stopAccessingSecurityScopedResource() } }

    // MARK: file operations (all through NSFileCoordinator, as Apple asks for files in other apps' locations)
    private let fm = FileManager.default

    func dir(_ parts: String...) -> URL { parts.reduce(url) { $0.appendingPathComponent($1, isDirectory: true) } }

    func mkdirs(_ d: URL) throws { try fm.createDirectory(at: d, withIntermediateDirectories: true) }

    /// Files in a folder with their sizes (folders left out).
    func list(_ d: URL) -> [String: Int64] {
        var out: [String: Int64] = [:]
        guard let items = try? fm.contentsOfDirectory(at: d, includingPropertiesForKeys: [.fileSizeKey, .isDirectoryKey], options: [.skipsHiddenFiles]) else { return out }
        for i in items {
            let v = try? i.resourceValues(forKeys: [.fileSizeKey, .isDirectoryKey])
            if v?.isDirectory == true { continue }
            out[i.lastPathComponent] = Int64(v?.fileSize ?? 0)
        }
        return out
    }

    /// The size of one file on the NAS, asked for directly (the folder list from the Files app can be out of date). nil = not there.
    func size(_ f: URL) -> Int64? {
        var cerr: NSError?
        var out: Int64?
        NSFileCoordinator().coordinate(readingItemAt: f, options: [.resolvesSymbolicLink], error: &cerr) { p in
            if let a = try? fm.attributesOfItem(atPath: p.path), (a[.type] as? FileAttributeType) != .typeDirectory {
                out = (a[.size] as? NSNumber)?.int64Value ?? 0
            }
        }
        return out
    }

    /// Copies a local file to the NAS under a temporary ".part" name, then renames it, so a cut-off copy never leaves a
    /// broken file under the real name. Never replaces an existing file unless `replace` is true: if the name is taken by a
    /// file of the same size it counts as already backed up (returns nil), otherwise the copy is saved as "name (2).ext" etc.
    /// Returns where the file was saved.
    @discardableResult
    func put(_ local: URL, to target: URL, replace: Bool = false) throws -> URL? {
        let part = target.appendingPathExtension("part")
        try? fm.removeItem(at: part)
        var err: Error?
        var cerr: NSError?
        NSFileCoordinator().coordinate(writingItemAt: part, options: .forReplacing, error: &cerr) { p in
            do { try fm.copyItem(at: local, to: p) } catch { err = error }
        }
        if let e = err ?? cerr { try? fm.removeItem(at: part); throw e }
        if replace {
            if fm.fileExists(atPath: target.path) { try fm.removeItem(at: target) }
            try fm.moveItem(at: part, to: target)
            return target
        }
        let mine = Int64((try? local.resourceValues(forKeys: [.fileSizeKey]).fileSize) ?? -1)
        let folder = target.deletingLastPathComponent()
        for name in BackupEngine.versionNames(target.lastPathComponent) {
            let t = folder.appendingPathComponent(name)
            guard let theirs = size(t) else {
                do { try fm.moveItem(at: part, to: t); return t }
                catch {
                    if size(t) != nil { continue }   // the name was taken just now: try the next one
                    try? fm.removeItem(at: part); throw error
                }
            }
            if theirs == mine { try? fm.removeItem(at: part); return nil }   // the same file is already there
        }
        try? fm.removeItem(at: part)
        throw PVError("\(target.lastPathComponent): too many copies with this name")
    }

    /// Adds text at the end of a file (the backup-log.csv). Nothing already in it is changed.
    func append(_ text: String, to f: URL, header: String) throws {
        var cerr: NSError?
        var err: Error?
        NSFileCoordinator().coordinate(writingItemAt: f, options: [], error: &cerr) { p in
            do {
                if !fm.fileExists(atPath: p.path) { try (header + text).data(using: .utf8)!.write(to: p); return }
                let h = try FileHandle(forWritingTo: p)
                defer { try? h.close() }
                try h.seekToEnd()
                try h.write(contentsOf: text.data(using: .utf8)!)
            } catch { err = error }
        }
        if let e = err ?? cerr { throw e }
    }
}

struct PVError: LocalizedError {
    let message: String
    init(_ m: String) { message = m }
    var errorDescription: String? { message }
}
