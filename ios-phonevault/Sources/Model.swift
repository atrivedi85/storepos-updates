import Foundation
import UIKit
import Photos
import Contacts
import BackgroundTasks

/// What to back up and how (kept in UserDefaults; nothing secret: the NAS sign-in is kept by the Files app, not by PhoneVault).
final class Settings {
    private let d = UserDefaults.standard
    var photos: Bool { get { d.object(forKey: "photos") as? Bool ?? true } set { d.set(newValue, forKey: "photos") } }
    var videos: Bool { get { d.object(forKey: "videos") as? Bool ?? true } set { d.set(newValue, forKey: "videos") } }
    var contacts: Bool { get { d.object(forKey: "contacts") as? Bool ?? true } set { d.set(newValue, forKey: "contacts") } }
    var auto: Bool { get { d.object(forKey: "auto") as? Bool ?? true } set { d.set(newValue, forKey: "auto") } }
    var appLock: Bool { get { d.bool(forKey: "applock") } set { d.set(newValue, forKey: "applock") } }
    var device: String {
        get { d.string(forKey: "device") ?? BackupEngine.cleanName(UIDevice.current.name) }
        set { let t = newValue.trimmingCharacters(in: .whitespaces); d.set(t.isEmpty ? nil : BackupEngine.cleanName(t), forKey: "device") }
    }
}

/// One backup run, as in the Android app's history (same CSV columns on the NAS).
struct RunRecord: Codable, Identifiable {
    var id = UUID()
    var start: Date
    var end: Date
    var trigger: String          // "Back up now" / "Automatic"
    var result: String           // Completed / Completed with errors / Failed / Cancelled
    var cats: [String: BackupEngine.CatCount]
    var skipped: Int
    var failed: Int
    var firstError: String?
    var uploaded: Int { cats.values.reduce(0) { $0 + $1.files } }
    var bytes: Int64 { cats.values.reduce(0) { $0 + $1.bytes } }

    static let csvHeader = ["start_time", "end_time", "duration_seconds", "started_by", "result", "phone",
        "photos_files", "photos_bytes", "videos_files", "videos_bytes", "audio_files", "audio_bytes",
        "contacts_files", "contacts_bytes", "folders_files", "folders_bytes",
        "total_files_uploaded", "total_bytes_uploaded", "already_backed_up", "failed", "first_error", "app_version"].joined(separator: ",") + "\r\n"

    func csvLine(phone: String, appVersion: String) -> String {
        let f = ISO8601DateFormatter(); f.formatOptions = [.withInternetDateTime]; f.timeZone = .current
        var cells = [f.string(from: start), f.string(from: end), "\(Int(end.timeIntervalSince(start)))", trigger, result, phone]
        for c in ["Photos", "Videos", "Audio", "Contacts", "Folders"] { cells += ["\(cats[c]?.files ?? 0)", "\(cats[c]?.bytes ?? 0)"] }
        cells += ["\(uploaded)", "\(bytes)", "\(skipped)", "\(failed)", firstError ?? "", appVersion]
        return cells.map { s in s.contains(where: { ",\"\n\r".contains($0) }) ? "\"" + s.replacingOccurrences(of: "\"", with: "\"\"") + "\"" : s }.joined(separator: ",") + "\r\n"
    }

    var summary: String {
        var parts: [String] = []
        for c in ["Photos", "Videos", "Contacts"] { if let n = cats[c], n.files > 0 { parts.append("\(n.files) \(c.lowercased())") } }
        if parts.isEmpty { return result == "Failed" ? (firstError ?? "Failed") : "Nothing new to back up" }
        return parts.joined(separator: ", ") + " (\(ByteCountFormatter.string(fromByteCount: bytes, countStyle: .file)))"
    }
}

/// The last 500 runs, kept on the phone (Application Support/backup-history.json).
enum History {
    static var file: URL {
        let d = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        try? FileManager.default.createDirectory(at: d, withIntermediateDirectories: true)
        return d.appendingPathComponent("backup-history.json")
    }
    static func load() -> [RunRecord] {
        guard let d = try? Data(contentsOf: file) else { return [] }
        return (try? JSONDecoder().decode([RunRecord].self, from: d)) ?? []
    }
    static func add(_ r: RunRecord) {
        var all = load(); all.insert(r, at: 0); if all.count > 500 { all = Array(all.prefix(500)) }
        if let d = try? JSONEncoder().encode(all) { try? d.write(to: file, options: .atomic) }
    }
}

/// The app's state for the screens.
@MainActor
final class AppModel: ObservableObject {
    static let shared = AppModel()
    static let taskId = "app.homevaultbackupapp.homevaultbackup.backup"

    let settings = Settings()
    @Published var running = false
    @Published var progress = Progress(step: "", item: "", done: 0, total: 0)
    @Published var history: [RunRecord] = History.load()
    @Published var destName = Destination.displayName
    /// Demo mode; also turned on by the launch argument `-pvDemo YES` (App Store screenshots).
    @Published var demo = UserDefaults.standard.bool(forKey: "pvDemo")
    /// Tab to open first (launch argument `-pvTab 0/1/2`, for screenshots).
    @Published var tab = UserDefaults.standard.integer(forKey: "pvTab")
    @Published var message: String?
    private var engine: BackupEngine?

    var appVersion: String { (Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String) ?? "1.0" }

    func askPermissions() async {
        _ = await PHPhotoLibrary.requestAuthorization(for: .readWrite)
        if settings.contacts { _ = try? await CNContactStore().requestAccess(for: .contacts) }
    }

    func setDestination(_ url: URL) {
        do { try Destination.save(url); destName = Destination.displayName; message = "Backups will go to \"\(destName)\"." }
        catch { message = "Could not use that folder: \(error.localizedDescription)" }
    }

    func cancel() { engine?.cancelled = true }

    /// One backup run (from the button, when the app opens, or from the background task).
    func backUp(trigger: String) async {
        if running || demo { return }
        guard Destination.isSet else { message = "Choose your NAS folder first (Settings tab)."; return }
        running = true
        let start = Date()
        let e = BackupEngine(settings: settings) { p in Task { @MainActor in AppModel.shared.progress = p } }
        engine = e
        var result = "Completed"
        do { try await e.run(); if e.tally.failed > 0 { result = "Completed with errors" } }
        catch is CancellationError { result = "Cancelled" }
        catch { result = "Failed"; if e.tally.firstError == nil { e.tally.firstError = error.localizedDescription } }
        let r = RunRecord(start: start, end: Date(), trigger: trigger, result: result, cats: e.tally.cats, skipped: e.tally.skipped, failed: e.tally.failed, firstError: e.tally.firstError)
        History.add(r)
        history = History.load()
        // one line per run in <phone>/backup-log.csv on the NAS (never fails the backup)
        if result != "Failed", let dest = try? Destination() {
            try? dest.append(r.csvLine(phone: settings.device, appVersion: appVersion), to: dest.dir(settings.device).appendingPathComponent("backup-log.csv"), header: RunRecord.csvHeader)
            dest.close()
        }
        UserDefaults.standard.set(Date(), forKey: "lastRun")
        message = "\(result): \(r.summary)"
        running = false
        engine = nil
    }

    /// Automatic backup: iOS runs it when the phone is charging and on Wi-Fi (at most about once a day), and the app
    /// also starts one when it is opened and the last run is more than a day old.
    func scheduleBackground() {
        guard settings.auto, Destination.isSet else { return }
        let r = BGProcessingTaskRequest(identifier: AppModel.taskId)
        r.requiresExternalPower = true
        r.requiresNetworkConnectivity = true
        r.earliestBeginDate = Date(timeIntervalSinceNow: 6 * 3600)
        try? BGTaskScheduler.shared.submit(r)
    }

    func autoOnOpen() {
        guard settings.auto, Destination.isSet, !demo else { return }
        let last = UserDefaults.standard.object(forKey: "lastRun") as? Date ?? .distantPast
        if Date().timeIntervalSince(last) > 20 * 3600 { Task { await backUp(trigger: "Automatic") } }
    }
}
