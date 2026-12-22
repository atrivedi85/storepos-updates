import Foundation

/// The hand-over between the Share Extension and the app: a folder in the App Group both can reach. The extension puts
/// one share in (words and files); the app takes it out and the folder is emptied. Nothing leaves the device here.
struct ShareInbox {
    static let group = "group.com.trivedipos.suite"
    static let maxBytes = 25 * 1024 * 1024
    static let maxFiles = 8
    static let maxAge: TimeInterval = 24 * 3600

    let folder: URL

    init(folder: URL) { self.folder = folder }

    /// nil when this build has no App Group (the Share Extension is not part of it).
    static var shared: ShareInbox? {
        FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group)
            .map { ShareInbox(folder: $0.appendingPathComponent("inbox", isDirectory: true)) }
    }

    struct Share {
        var text = ""
        var files: [(name: String, data: Data)] = []
        var tooBig = false
    }

    private struct Note: Codable { var text: String; var names: [String]; var at: Date }

    /// Replaces anything still waiting: the newest share is the one the person means. false = nothing was kept.
    @discardableResult
    func put(text: String, files: [(name: String, data: Data)]) -> Bool {
        clear()
        let kept = Array(files.prefix(Self.maxFiles))
        if kept.reduce(0, { $0 + $1.data.count }) > Self.maxBytes || (text.isEmpty && kept.isEmpty) { return false }
        do {
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            var names: [String] = []
            for (i, f) in kept.enumerated() {
                let name = (f.name as NSString).lastPathComponent
                try f.data.write(to: folder.appendingPathComponent("\(i)"), options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
                names.append(name.isEmpty || name == "." || name == ".." ? "file" : name)
            }
            // written last: a half-written share is never picked up
            try JSONEncoder().encode(Note(text: text, names: names, at: Date())).write(to: note, options: .atomic)
            return true
        } catch { clear(); return false }
    }

    func take(now: Date = Date()) -> Share? {
        guard let d = try? Data(contentsOf: note), let n = try? JSONDecoder().decode(Note.self, from: d) else { return nil }
        defer { clear() }
        if now.timeIntervalSince(n.at) > Self.maxAge { return nil }
        var out = Share(text: n.text)
        var total = 0
        for (i, name) in n.names.prefix(Self.maxFiles).enumerated() {
            guard let data = try? Data(contentsOf: folder.appendingPathComponent("\(i)")) else { continue }
            total += data.count
            if total > Self.maxBytes { out.tooBig = true; break }
            out.files.append((name, data))
        }
        return out
    }

    func clear() { try? FileManager.default.removeItem(at: folder) }

    private var note: URL { folder.appendingPathComponent("share.json") }
}
