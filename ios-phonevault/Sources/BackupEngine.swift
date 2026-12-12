import Foundation
import Photos
import Contacts
import UIKit

/// The same rules as the Android app's BackupEngine:
/// - incremental and stateless: a file is skipped when the NAS already holds the same name and size;
/// - nothing on the NAS is ever overwritten or deleted; a different file with a name already used is saved as "name (2).ext";
/// - files go up under a ".part" name first and are renamed when complete;
/// - contacts.vcf is the latest copy, and dated copies in contacts/history are never overwritten.
/// Photos and videos go to <phone>/media/iPhone/<year-month>/ (Android uses the phone's own folder names, e.g. media/DCIM/Camera).
struct Progress { var step: String; var item: String; var done: Int; var total: Int }

final class BackupEngine {
    struct CatCount: Codable { var files = 0; var bytes: Int64 = 0 }
    final class Tally {
        var cats: [String: CatCount] = [:]
        var skipped = 0, failed = 0
        var firstError: String?
        func add(_ cat: String, _ bytes: Int64) { var c = cats[cat] ?? CatCount(); c.files += 1; c.bytes += bytes; cats[cat] = c }
        var uploaded: Int { cats.values.reduce(0) { $0 + $1.files } }
        var bytes: Int64 { cats.values.reduce(0) { $0 + $1.bytes } }
    }

    let settings: Settings
    let report: (Progress) -> Void
    let tally = Tally()
    var cancelled = false

    init(settings: Settings, report: @escaping (Progress) -> Void) {
        self.settings = settings
        self.report = report
    }

    private struct Item { let cat: String; let dir: [String]; let name: String; let size: Int64; let asset: PHAsset; let resource: PHAssetResource }

    static func versionNames(_ name: String) -> AnySequence<String> {
        let ns = name as NSString
        let ext = ns.pathExtension.isEmpty ? "" : "." + ns.pathExtension
        let base = ns.deletingPathExtension
        return AnySequence(sequence(first: 1) { $0 + 1 }.lazy.map { $0 == 1 ? name : "\(base) (\($0))\(ext)" })
    }

    static func cleanName(_ s: String) -> String {
        let bad = CharacterSet(charactersIn: "\\/:*?\"<>|").union(.controlCharacters)
        let t = s.components(separatedBy: bad).joined(separator: "_").trimmingCharacters(in: .whitespaces)
        return t.isEmpty ? "file" : t
    }

    /// Runs one backup. Throws only when the run could not happen at all (no NAS, or too many errors in a row).
    func run() async throws {
        report(Progress(step: "Opening your NAS folder", item: Destination.displayName, done: 0, total: 0))
        let dest = try Destination()
        defer { dest.close() }
        let root = dest.dir(settings.device)
        try dest.mkdirs(root)

        report(Progress(step: "Scanning iPhone", item: "", done: 0, total: 0))
        let items = await collect()
        if settings.contacts { backupContacts(dest, root: root) }

        var dirCache: [String: [String: Int64]] = [:]
        var streak = 0
        for (i, it) in items.enumerated() {
            if cancelled { throw CancellationError() }
            report(Progress(step: "Backing up", item: it.name, done: i, total: items.count))
            do {
                let d = it.dir.reduce(root) { $0.appendingPathComponent($1, isDirectory: true) }
                let key = d.path
                if dirCache[key] == nil { try dest.mkdirs(d); dirCache[key] = dest.list(d) }
                var existing = dirCache[key]!
                // same name (or an earlier "name (n)") with the same size already there: skip
                var target = it.name
                for n in BackupEngine.versionNames(it.name) {
                    // the folder list can be out of date (Files app): ask for the file itself before saying it is not there
                    guard let size = existing[n] ?? dest.size(d.appendingPathComponent(n)) else { target = n; break }
                    existing[n] = size
                    if it.size > 0 && size == it.size { target = ""; break }
                }
                if target.isEmpty { tally.skipped += 1; streak = 0; continue }
                let local = try await export(it)
                defer { try? FileManager.default.removeItem(at: local) }
                let bytes = Int64((try? local.resourceValues(forKeys: [.fileSizeKey]).fileSize) ?? 0)
                guard let saved = try dest.put(local, to: d.appendingPathComponent(target)) else {
                    existing[target] = bytes; dirCache[key] = existing
                    tally.skipped += 1; streak = 0; continue   // it was already on the NAS
                }
                existing[saved.lastPathComponent] = it.size > 0 ? it.size : bytes
                dirCache[key] = existing
                tally.add(it.cat, bytes)
                streak = 0
            } catch is CancellationError {
                throw CancellationError()
            } catch {
                tally.failed += 1
                streak += 1
                if tally.firstError == nil { tally.firstError = error.localizedDescription }
                if streak >= 5 { throw PVError("Too many errors in a row: \(tally.firstError ?? "")") }
            }
        }
        report(Progress(step: "Done", item: "", done: items.count, total: items.count))
    }

    /// Photos and videos from the photo library (originals, with their location data), oldest first.
    private func collect() async -> [Item] {
        var out: [Item] = []
        let status = PHPhotoLibrary.authorizationStatus(for: .readWrite)
        guard status == .authorized || status == .limited else { return out }
        let fmt = DateFormatter(); fmt.locale = Locale(identifier: "en_US_POSIX"); fmt.dateFormat = "yyyy-MM"
        let opts = PHFetchOptions()
        opts.sortDescriptors = [NSSortDescriptor(key: "creationDate", ascending: true)]
        opts.includeHiddenAssets = false
        let assets = PHAsset.fetchAssets(with: opts)
        assets.enumerateObjects { a, _, _ in
            let isVideo = a.mediaType == .video
            if isVideo && !self.settings.videos { return }
            if a.mediaType == .image && !self.settings.photos { return }
            if a.mediaType != .image && a.mediaType != .video { return }
            let res = PHAssetResource.assetResources(for: a)
            // the original photo or video (Live Photos: the still picture; edits are not separate files here)
            guard let r = res.first(where: { $0.type == (isVideo ? .video : .photo) }) ?? res.first else { return }
            let size = (r.value(forKey: "fileSize") as? NSNumber)?.int64Value ?? 0
            let month = a.creationDate.map { fmt.string(from: $0) } ?? "undated"
            out.append(Item(cat: isVideo ? "Videos" : "Photos", dir: ["media", "iPhone", month], name: BackupEngine.cleanName(r.originalFilename), size: size, asset: a, resource: r))
        }
        return out
    }

    /// Writes one photo/video to a temporary file (downloads it from iCloud Photos first if needed).
    private func export(_ it: Item) async throws -> URL {
        let tmp = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString + "-" + it.name)
        let o = PHAssetResourceRequestOptions()
        o.isNetworkAccessAllowed = true
        try await withCheckedThrowingContinuation { (c: CheckedContinuation<Void, Error>) in
            PHAssetResourceManager.default().writeData(for: it.resource, toFile: tmp, options: o) { e in
                if let e = e { c.resume(throwing: e) } else { c.resume() }
            }
        }
        return tmp
    }

    private func backupContacts(_ dest: Destination, root: URL) {
        guard CNContactStore.authorizationStatus(for: .contacts) == .authorized else { return }
        do {
            let store = CNContactStore()
            var all: [CNContact] = []
            let req = CNContactFetchRequest(keysToFetch: [CNContactVCardSerialization.descriptorForRequiredKeys()])
            try store.enumerateContacts(with: req) { c, _ in all.append(c) }
            if all.isEmpty { return }
            let data = try CNContactVCardSerialization.data(with: all)
            let tmp = FileManager.default.temporaryDirectory.appendingPathComponent("contacts.vcf")
            try data.write(to: tmp)
            defer { try? FileManager.default.removeItem(at: tmp) }
            let dir = root.appendingPathComponent("contacts", isDirectory: true)
            try dest.mkdirs(dir)
            try dest.put(tmp, to: dir.appendingPathComponent("contacts.vcf"), replace: true)
            let history = dir.appendingPathComponent("history", isDirectory: true)
            try dest.mkdirs(history)
            let old = dest.list(history).filter { $0.key.hasSuffix(".vcf") }
            let newest = old.keys.max()
            if newest == nil || old[newest!] != Int64(data.count) {
                let f = DateFormatter(); f.locale = Locale(identifier: "en_US_POSIX"); f.dateFormat = "yyyy-MM-dd_HHmm"
                let name = BackupEngine.versionNames("contacts-\(f.string(from: Date())).vcf").first { old[$0] == nil }!
                if try dest.put(tmp, to: history.appendingPathComponent(name)) != nil { tally.add("Contacts", Int64(data.count)) }
            }
        } catch {
            if tally.firstError == nil { tally.firstError = "Contacts: \(error.localizedDescription)" }
        }
    }
}
