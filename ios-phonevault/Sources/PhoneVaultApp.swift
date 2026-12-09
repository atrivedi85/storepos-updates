import SwiftUI
import BackgroundTasks
import LocalAuthentication
import UniformTypeIdentifiers

@main
struct PhoneVaultApp: App {
    @Environment(\.scenePhase) private var phase
    @StateObject private var model = AppModel.shared
    @State private var locked = AppModel.shared.settings.appLock
    @State private var leftAt: Date?

    init() {
        BGTaskScheduler.shared.register(forTaskWithIdentifier: AppModel.taskId, using: nil) { task in
            guard let t = task as? BGProcessingTask else { task.setTaskCompleted(success: false); return }
            let job = Task { @MainActor in
                await AppModel.shared.backUp(trigger: "Automatic")
                AppModel.shared.scheduleBackground()
                t.setTaskCompleted(success: true)
            }
            t.expirationHandler = { Task { @MainActor in AppModel.shared.cancel() }; job.cancel() }
        }
    }

    var body: some Scene {
        WindowGroup {
            ZStack {
                RootView().environmentObject(model)
                if locked { LockView { unlock() } }
            }
            .onAppear { if locked { unlock() } }
        }
        .onChange(of: phase) { p in
            switch p {
            case .active:
                if model.settings.appLock, let t = leftAt, Date().timeIntervalSince(t) > 60 { locked = true; unlock() }
                if !locked { model.autoOnOpen() }
            case .background:
                leftAt = Date()
                model.scheduleBackground()
            default: break
            }
        }
    }

    private func unlock() {
        let ctx = LAContext()
        var e: NSError?
        guard ctx.canEvaluatePolicy(.deviceOwnerAuthentication, error: &e) else { locked = false; return }
        ctx.evaluatePolicy(.deviceOwnerAuthentication, localizedReason: "Unlock PhoneVault") { ok, _ in
            DispatchQueue.main.async { if ok { locked = false; model.autoOnOpen() } }
        }
    }
}

struct LockView: View {
    let unlock: () -> Void
    var body: some View {
        ZStack {
            Color(red: 0.05, green: 0.2, blue: 0.45).ignoresSafeArea()
            VStack(spacing: 18) {
                Image(systemName: "lock.fill").font(.system(size: 54)).foregroundColor(.white)
                Text("PhoneVault is locked").font(.title3.bold()).foregroundColor(.white)
                Button("Unlock", action: unlock).buttonStyle(.borderedProminent).tint(.white).foregroundColor(.blue)
            }
        }
    }
}

struct RootView: View {
    @EnvironmentObject var model: AppModel
    var body: some View {
        TabView(selection: $model.tab) {
            BackupTab().tabItem { Label("Backup", systemImage: "externaldrive.fill.badge.icloud") }.tag(0)
            HistoryTab().tabItem { Label("History", systemImage: "clock.arrow.circlepath") }.tag(1)
            SettingsTab().tabItem { Label("Settings", systemImage: "gearshape") }.tag(2)
        }
        .alert(model.message ?? "", isPresented: Binding(get: { model.message != nil }, set: { if !$0 { model.message = nil } })) {
            Button("OK", role: .cancel) { }
        }
    }
}

// MARK: - Backup tab
struct BackupTab: View {
    @EnvironmentObject var model: AppModel
    var body: some View {
        NavigationView {
            List {
                Section {
                    HStack(spacing: 14) {
                        Image(systemName: model.demo || !model.destName.isEmpty ? "checkmark.shield.fill" : "exclamationmark.triangle.fill")
                            .font(.largeTitle).foregroundColor(model.demo || !model.destName.isEmpty ? .green : .orange)
                        VStack(alignment: .leading, spacing: 4) {
                            Text(model.demo ? "Demo NAS (sample)" : model.destName.isEmpty ? "No NAS folder yet" : model.destName).font(.headline)
                            Text(lastText).font(.subheadline).foregroundColor(.secondary)
                        }
                    }.padding(.vertical, 6)
                    if model.running || model.demo && model.progress.total > 0 {
                        VStack(alignment: .leading, spacing: 6) {
                            Text(model.progress.step).font(.subheadline.bold())
                            if model.progress.total > 0 { ProgressView(value: Double(model.progress.done), total: Double(max(model.progress.total, 1))) }
                            else { ProgressView() }
                            Text(model.progress.item).font(.caption).foregroundColor(.secondary).lineLimit(1)
                        }
                        Button("Stop", role: .destructive) { model.cancel() }
                    } else {
                        Button { Task { await model.askPermissions(); if model.demo { await demoRun() } else { await model.backUp(trigger: "Back up now") } } } label: {
                            Label("Back up now", systemImage: "arrow.up.circle.fill").font(.headline)
                        }
                    }
                }
                if model.destName.isEmpty && !model.demo {
                    Section("Get started") {
                        Text("1. Open the **Files** app → ⋯ (top right) → **Connect to Server** → type your NAS address, for example **smb://192.168.1.10**, and sign in with your NAS user name and password.")
                        Text("2. Come back here → **Settings** → **Choose NAS folder** → pick the folder for backups on your NAS.")
                        Text("3. Tap **Back up now**.")
                    }.font(.subheadline)
                }
                Section("Backup history") {
                    let runs = model.demo ? DemoData.history : model.history
                    if runs.isEmpty { Text("No backups yet").foregroundColor(.secondary) }
                    ForEach(runs.prefix(3)) { RunRow(r: $0) }
                }
            }
            .navigationTitle("PhoneVault")
        }.navigationViewStyle(.stack)
    }

    var lastText: String {
        let runs = model.demo ? DemoData.history : model.history
        guard let r = runs.first else { return "Never backed up" }
        return "Last backup " + RelativeDateTimeFormatter().localizedString(for: r.end, relativeTo: Date()) + " · " + r.result
    }

    @MainActor func demoRun() async {
        for i in 0...20 {
            model.progress = Progress(step: i == 20 ? "Done" : "Backing up (demo)", item: "IMG_\(4100 + i).HEIC", done: i, total: 20)
            try? await Task.sleep(nanoseconds: 120_000_000)
        }
        model.progress = Progress(step: "", item: "", done: 0, total: 0)
        model.message = "Demo: nothing was copied. Choose your NAS folder in Settings to back up for real."
    }
}

struct RunRow: View {
    let r: RunRecord
    var body: some View {
        VStack(alignment: .leading, spacing: 3) {
            HStack {
                Image(systemName: r.result == "Completed" ? "checkmark.circle.fill" : r.result == "Cancelled" ? "stop.circle.fill" : "exclamationmark.circle.fill")
                    .foregroundColor(r.result == "Completed" ? .green : r.result == "Cancelled" ? .gray : .orange)
                Text(r.end, style: .date).font(.subheadline.bold())
                Text(r.end, style: .time).font(.subheadline)
                Spacer()
                Text(r.trigger).font(.caption).foregroundColor(.secondary)
            }
            Text(r.summary).font(.subheadline)
            if r.skipped > 0 { Text("\(r.skipped) already backed up").font(.caption).foregroundColor(.secondary) }
            if let e = r.firstError, r.failed > 0 || r.result == "Failed" { Text(e).font(.caption).foregroundColor(.red) }
        }.padding(.vertical, 2)
    }
}

struct HistoryTab: View {
    @EnvironmentObject var model: AppModel
    var body: some View {
        NavigationView {
            let runs = model.demo ? DemoData.history : model.history
            List {
                if runs.isEmpty { Text("No backups yet").foregroundColor(.secondary) }
                ForEach(runs) { RunRow(r: $0) }
                Section { Text("A line for every backup is also added to backup-log.csv in your phone's folder on the NAS.").font(.footnote).foregroundColor(.secondary) }
            }.navigationTitle("History")
        }.navigationViewStyle(.stack)
    }
}

// MARK: - Settings tab
struct SettingsTab: View {
    @EnvironmentObject var model: AppModel
    @State private var picking = false
    @State private var photos = AppModel.shared.settings.photos
    @State private var videos = AppModel.shared.settings.videos
    @State private var contacts = AppModel.shared.settings.contacts
    @State private var auto = AppModel.shared.settings.auto
    @State private var lock = AppModel.shared.settings.appLock
    @State private var device = AppModel.shared.settings.device

    var body: some View {
        NavigationView {
            Form {
                Section(header: Text("Your NAS"), footer: Text("First connect the NAS in the Files app: ⋯ → Connect to Server → smb://<NAS address>. PhoneVault never sees your NAS password; the Files app keeps it.")) {
                    HStack { Text("Backup folder"); Spacer(); Text(model.destName.isEmpty ? "not chosen" : model.destName).foregroundColor(.secondary) }
                    Button("Choose NAS folder…") { picking = true }
                    if !model.destName.isEmpty { Button("Forget this folder", role: .destructive) { Destination.forget(); model.destName = "" } }
                    TextField("This iPhone's name on the NAS", text: $device).onSubmit { model.settings.device = device; device = model.settings.device }
                }
                Section("What to back up") {
                    Toggle("Photos", isOn: $photos).onChange(of: photos) { model.settings.photos = $0 }
                    Toggle("Videos", isOn: $videos).onChange(of: videos) { model.settings.videos = $0 }
                    Toggle("Contacts", isOn: $contacts).onChange(of: contacts) { model.settings.contacts = $0 }
                }
                Section(footer: Text("iPhone lets apps work in the background only now and then: PhoneVault backs up when the phone is charging on Wi-Fi, and when you open the app if the last backup is more than a day old.")) {
                    Toggle("Automatic backup", isOn: $auto).onChange(of: auto) { model.settings.auto = $0; if $0 { model.scheduleBackground() } }
                }
                Section {
                    Toggle("Lock with Face ID / passcode", isOn: $lock).onChange(of: lock) { model.settings.appLock = $0 }
                    Toggle("Demo mode (no NAS needed)", isOn: $model.demo)
                }
                Section { Text("PhoneVault \(model.appVersion)").foregroundColor(.secondary)
                    Link("Privacy policy", destination: URL(string: "https://trivedipos.com/phonevault/privacy/")!) }
            }
            .navigationTitle("Settings")
            .fileImporter(isPresented: $picking, allowedContentTypes: [.folder]) { r in
                if case .success(let url) = r { model.setDestination(url) }
            }
        }.navigationViewStyle(.stack)
    }
}

/// Sample history for demo mode and the App Store screenshots (nothing is read or written).
enum DemoData {
    static let history: [RunRecord] = {
        let now = Date()
        func r(_ h: Double, _ p: Int, _ v: Int, _ c: Int, _ bytes: Int64, _ trig: String) -> RunRecord {
            var cats: [String: BackupEngine.CatCount] = [:]
            if p > 0 { cats["Photos"] = .init(files: p, bytes: bytes * 6 / 10) }
            if v > 0 { cats["Videos"] = .init(files: v, bytes: bytes * 4 / 10) }
            if c > 0 { cats["Contacts"] = .init(files: c, bytes: 48_000) }
            return RunRecord(start: now.addingTimeInterval(-h * 3600 - 240), end: now.addingTimeInterval(-h * 3600), trigger: trig, result: "Completed", cats: cats, skipped: 4210, failed: 0, firstError: nil)
        }
        return [r(3, 42, 3, 1, 1_200_000_000, "Automatic"), r(27, 17, 0, 0, 96_000_000, "Back up now"), r(51, 8, 1, 1, 310_000_000, "Automatic"), r(75, 0, 0, 0, 0, "Automatic")]
    }()
}
