import SwiftUI
import WebKit
import Network
import UniformTypeIdentifiers

enum Screen: Equatable { case loading, signIn, home, tool, page }

struct SavedFile: Identifiable, Equatable {
    let id = UUID()
    let url: URL
}

/// A question asked from the bottom of the screen.
enum Ask: Identifiable {
    case signOut
    case openWith([Tool])
    case report(String)

    var id: String { title }
    var title: String {
        switch self {
        case .signOut: return "Sign out?"
        case .openWith: return "Open this file in"
        case .report: return "Report a problem with an answer"
        }
    }
    var message: String? {
        switch self {
        case .signOut: return "You will sign in again to use Ledger Desk, PdfStudio and TrivediAI on this device."
        case .report: return "This starts an e-mail to us. Nothing is sent until you send it."
        default: return nil
        }
    }
}

/// Something from another app, waiting to go into PdfStudio or a TrivediAI chat.
struct Incoming {
    struct File { let name: String; let mime: String; let data: Data }
    var text = ""
    var files: [File] = []
    init(text: String = "", files: [File]) { self.text = text; self.files = files }
    init(name: String, mime: String, data: Data) { files = [File(name: name, mime: mime, data: data)] }
}

@MainActor
final class AppModel: ObservableObject, PaneHost {
    static let signInURL = URL(string: Logic.base + "/signin?next=%2Faccount")!
    static let supportEmail = "atrivedi2508@gmail.com"     // the contact shown on trivedipos.com

    @Published var screen: Screen = .loading { didSet { turn() } }
    @Published var enabled: [Tool] = []
    @Published var userName = ""
    @Published var note = ""
    @Published var gauge = ""
    @Published var current: Tool = .ledger { didSet { turn() } }
    @Published var panes: [Tool: WebPane] = [:]
    @Published var gate: WebPane?
    @Published var page: WebPane?
    @Published var popup: WebPane?
    @Published var saved: SavedFile?
    @Published var preview: SavedFile?
    @Published var asking: Ask?
    @Published var problem: String?
    @Published var locked = false
    @Published var lockOn = false
    @Published var showProfile = false
    @Published var pageTitle = ""

    /// PdfStudio switches to its computer layout when a phone is turned sideways, so on an iPhone it stays upright.
    static func uprightOnly(screen: Screen, tool: Tool, phone: Bool) -> Bool { phone && screen == .tool && tool == .pdf }

    private func turn() {
        let only = Self.uprightOnly(screen: screen, tool: current, phone: UIDevice.current.userInterfaceIdiom == .phone)
        guard only != Orientation.uprightOnly else { return }
        Orientation.uprightOnly = only
        Orientation.apply()
    }

    var entered = false
    private(set) var online = true
    private var knowAccess = false
    private var checking = false
    private var cameFromTool = false
    private var demo = false
    private var returnTo: Tool?          // where the person was when the sign-in ran out
    private var started = false
    private var incoming: Incoming?
    private var backgroundedAt: Date?
    private var authBusy = false
    private let files = FileActions()
    private let network = NWPathMonitor()
    private let defaults = UserDefaults.standard

    var last: Tool? { defaults.string(forKey: "last").flatMap(Tool.init(rawValue:)) }
    var greeting: String { Logic.greeting(hour: Calendar.current.component(.hour, from: Date()), name: userName) }
    /// The tab bar shows on Home, the apps and the account pages (with one app too: it is the way Home).
    var switcher: Bool { (screen == .tool || screen == .page || screen == .home) && knowAccess && !enabled.isEmpty }
    /// The web page on the screen now (not Home).
    var visiblePane: WebPane? {
        switch screen {
        case .tool: return panes[current]
        case .signIn: return gate
        default: return nil
        }
    }

    func start() async {
        guard !started else { return }
        started = true
        network.pathUpdateHandler = { [weak self] p in
            let up = p.status == .satisfied
            Task { @MainActor in self?.online = up }
        }
        network.start(queue: DispatchQueue(label: "network"))
        #if DEBUG
        await TestSupport.resetIfAsked()
        #endif
        lockOn = defaults.bool(forKey: "applock") && AppAuth.status() == "ok"   // if the passcode was removed, never lock the person out
        if ProcessInfo.processInfo.environment["XCTestConfigurationFilePath"] != nil { return }   // tests make their own pages
        #if DEBUG
        if let d = defaults.string(forKey: "demo") { demo = true; showDemo(d); return }
        #endif
        if lockOn { locked = true; unlock() }
        await Access.restore()
        pickUpShared()
        await checkAccess(first: true)
    }

    // MARK: - who is signed in

    func refreshAccess() async { await checkAccess(first: false) }

    func checkAccess(first: Bool) async {
        if demo || checking { return }
        checking = true
        let a = await Access.check()
        checking = false
        answered(a, first: first)
    }

    private func answered(_ a: AccessAnswer, first: Bool) {
        if a.code == 401 { signedOut(); return }
        if a.code == 200 {
            let before = defaults.string(forKey: "who") ?? ""
            if !before.isEmpty && before != a.who {      // another person: nothing of the last one stays
                dropPanes(); defaults.removeObject(forKey: "last"); returnTo = nil
            }
            userName = a.name
            enabled = a.apps
            knowAccess = true
            note = ""
            defaults.set(a.who, forKey: "who")
            defaults.set(a.name, forKey: "name")
            defaults.set(a.apps.map(\.rawValue), forKey: "apps")
            for t in Tool.allCases where !enabled.contains(t) { panes[t] = nil }
            if screen == .signIn || screen == .loading {
                let justSignedIn = screen == .signIn
                keepSignInView()
                let back = justSignedIn ? returnTo : nil
                returnTo = nil
                if incoming != nil { showHome(); offerIncoming() }
                else if let t = back, enabled.contains(t) { open(t) }
                else if let only = Logic.landing(enabled, justSignedIn: justSignedIn) { open(only) }
                else { showHome() }
            } else if screen == .tool && !enabled.contains(current) { showHome() }
            #if DEBUG
            TestSupport.openAsked(self)
            #endif
            askGauge()
            return
        }
        // the website could not be reached
        let line = online ? "trivedipos.com is not answering. Wait a minute, then pull down to check again." : "You're offline. Check Wi-Fi or mobile data, then pull down to check again."
        if !knowAccess && first {
            if let apps = defaults.stringArray(forKey: "apps") {
                enabled = apps.compactMap(Tool.init(rawValue:))
                userName = defaults.string(forKey: "name") ?? ""
                knowAccess = true
                note = line
                showHome()
            } else { openSignIn() }          // shows its own "Try again" if there is no internet
        } else if screen == .home { note = line }
    }

    private func askGauge() {
        guard !demo, enabled.contains(.ai) else { gauge = ""; return }
        Task { gauge = await Access.gauge() }
    }

    func openSignIn() {
        popup = nil
        let g = gate ?? WebPane(kind: .gate, host: self)
        gate = g
        screen = .signIn
        g.load(Self.signInURL)
    }

    /// The sign-in page unlocks the person's books inside its own web view, so that view becomes Ledger Desk's and the
    /// password is not asked a second time. Without Ledger Desk it is thrown away.
    private func keepSignInView() {
        guard let g = gate else { return }
        gate = nil
        if enabled.contains(.ledger) && panes[.ledger] == nil {
            g.becomeLedger()
            panes[.ledger] = g
        }
    }

    private func signedOut() {
        if screen == .signIn { return }
        returnTo = screen == .tool ? current : nil
        dropPanes()
        enabled = []
        knowAccess = false
        openSignIn()
    }

    func signOut() {
        if demo { return }
        Task {
            dropPanes()
            returnTo = nil
            incoming = nil
            ShareInbox.shared?.clear()
            for k in ["who", "name", "apps", "last"] { defaults.removeObject(forKey: k) }
            enabled = []
            userName = ""
            gauge = ""
            note = ""
            saved = nil
            knowAccess = false
            screen = .loading
            await Access.signOut()
            openSignIn()
        }
    }

    private func dropPanes() {
        panes = [:]
        page = nil
        popup = nil
        gate = nil
    }

    // MARK: - screens

    func open(_ t: Tool) { open(t, url: nil) }

    private func open(_ t: Tool, url: URL?) {
        popup = nil
        guard enabled.contains(t) else { problem = "\(t.title) is not turned on for your account."; return }
        let p = panes[t] ?? WebPane(kind: PaneKind(rawValue: t.rawValue)!, host: self)
        if panes[t] == nil {
            panes[t] = p
            p.setLock(status: AppAuth.status(), on: lockOn)
        }
        current = t
        defaults.set(t.rawValue, forKey: "last")
        screen = .tool
        saved = nil
        if let u = url { p.load(u) } else if !p.started { p.load(t.url) }
    }

    /// A Home shortcut: open the app, and once its page is ready press the thing in it (give up quietly after a while).
    func quick(_ q: Quick) {
        open(q.tool)
        press(q, tries: 0)
    }

    private func press(_ q: Quick, tries: Int) {
        guard screen == .tool, current == q.tool, let p = panes[q.tool] else { return }
        p.web.evaluateJavaScript(q.script) { [weak self] done, _ in
            if (done as? Bool) == true || tries >= 40 { return }
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.3) { self?.press(q, tries: tries + 1) }
        }
    }

    func showHome() {
        if gate != nil && !knowAccess { screen = .signIn; return }   // not signed in: there is no Home yet
        popup = nil
        saved = nil
        entered = entered || screen == .home
        dismissKeyboard()
        screen = .home
        askGauge()
    }

    private func dismissKeyboard() { UIApplication.shared.sendAction(#selector(UIResponder.resignFirstResponder), to: nil, from: nil, for: nil) }

    func openAccount() { openPage("/account") }

    func reload(_ t: Tool) {
        panes[t]?.tryAgain()
        open(t)
    }

    /// My account, delete account and the privacy pages, on their own screen.
    func openPage(_ path: String) {
        guard let url = URL(string: Logic.base + path) else { return }
        openPage(url)
    }

    private func openPage(_ url: URL) {
        popup = nil
        if screen != .page { cameFromTool = screen == .tool }
        let p = WebPane(kind: .page, host: self)
        page = p
        pageTitle = url.path.contains("privacy") ? "Privacy policy" : url.path == "/delete-account" ? "Delete account" : "My account"
        screen = .page
        p.load(url)
    }

    func leavePage() {
        if let p = page, p.web.canGoBack { p.web.goBack(); return }
        // the account may just have been deleted: ask, so the sign-in screen comes up
        if pageTitle == "Delete account" { Task { await checkAccess(first: false) } }
        page = nil
        if cameFromTool && panes[current] != nil { screen = .tool } else if knowAccess { showHome() } else { screen = .signIn }
    }

    func popupClosed() { popup = nil }

    /// Back, from a gesture or VoiceOver's two-finger "escape": the preview, then the page, then its history, then Home.
    func back() {
        if popup != nil { popup = nil; return }
        switch screen {
        case .page: leavePage()
        case .tool: panes[current]?.goBack()
        case .signIn: if let g = gate, g.web.canGoBack { g.web.goBack() }
        default: break
        }
    }

    func paneNothingBack(_ pane: WebPane) { if screen == .tool && panes[current] === pane { showHome() } }

    // MARK: - PaneHost: links

    private func safari(_ url: URL) {
        UIApplication.shared.open(url) { [weak self] ok in
            if !ok { Task { @MainActor in self?.problem = "No app on this device can open that link." } }
        }
    }

    func pane(_ pane: WebPane, follow url: URL, type: WKNavigationType) -> Bool {
        let r = Logic.route(url.absoluteString)
        let signingIn = pane === gate
        let back = type == .backForward
        if pane === popup {
            switch r.kind {
            case .inside, .tool: return false                    // e.g. PdfStudio's "verify" page, a video page
            case .browser: popup = nil; safari(url)
            case .account: popup = nil; openPage(url)
            default: popup = nil
            }
            return true
        }
        switch r.kind {
        case .inside: return false
        case .signIn:
            if signingIn { return false }
            // signed out in there? Then the sign-in screen comes up.
            if !back { Task { await checkAccess(first: false) } }
            return true
        case .home:
            if !back {
                Task { await checkAccess(first: false) }
                if !signingIn { showHome() }
            }
            return true
        case .account:
            if signingIn {
                if url.path == "/account" { Task { await checkAccess(first: true) }; return true }   // signed in
                return false
            }
            if pane === page { return false }
            if !back { openPage(url) }
            return true
        case .tool:
            guard let t = r.tool else { return true }
            if signingIn { Task { await checkAccess(first: true) }; return true }
            if pane.tool == t { return false }
            if !back { open(t, url: url) }
            return true
        case .browser:
            safari(url)
            return true
        case .block:
            return true
        }
    }

    func pane(_ pane: WebPane, newWindow configuration: WKWebViewConfiguration, for action: WKNavigationAction) -> WKWebView? {
        let url = action.request.url
        let r = url.map { Logic.route($0.absoluteString) } ?? Logic.Route(.inside)
        switch r.kind {
        case .inside:
            break
        case .tool:
            if let t = r.tool, t != pane.tool, pane !== popup, let u = url { open(t, url: u); return nil }
        case .browser: if let u = url { safari(u) }; return nil
        case .account: if let u = url { openPage(u) }; return nil
        case .signIn: if let u = url { safari(u) }; return nil        // "Create an account" on PdfStudio's lock screen
        default: return nil
        }
        if pane === popup, let u = url { pane.web.load(URLRequest(url: u)); return nil }
        let p = WebPane(kind: .popup, host: self, configuration: configuration)
        p.loadedOnce = true
        popup = p
        return p.web
    }

    func paneClosed(_ pane: WebPane) { if pane === popup { popup = nil } }

    func paneFinished(_ pane: WebPane) {
        // PdfStudio shows its own sign-in form when the session has ended
        if pane.tool == .pdf && (pane.web.title ?? "").contains("Sign in") { Task { await checkAccess(first: false) } }
        // in case the sign-in page moved on without asking
        if pane === gate && pane.web.url?.path == "/account" { Task { await checkAccess(first: true) } }
    }

    // MARK: - PaneHost: files and the helper script's messages

    func pane(_ pane: WebPane, saved file: URL) {
        if pane === popup { popup = nil }
        saved = SavedFile(url: file)
        UIAccessibility.post(notification: .announcement, argument: "Saved \(file.lastPathComponent)")
    }

    func paneDownloadFailed(_ pane: WebPane) { problem = "The download failed. Check your internet and try again." }

    func share(_ items: [Any]) { files.share(items) }

    func pane(_ pane: WebPane, message m: [String: Any]) {
        let type = m["t"] as? String ?? ""
        let text = m["text"] as? String ?? ""
        let name = Logic.fileName(m["name"] as? String, url: nil, mime: "application/pdf")
        let bytes = (m["data"] as? String).flatMap { Data(base64Encoded: $0, options: .ignoreUnknownCharacters) }
        let pdf = pane.kind == .pdf
        func reply(_ ok: Bool, _ words: String) {
            let q = (try? JSONSerialization.data(withJSONObject: [words])).flatMap { String(data: $0, encoding: .utf8) } ?? "[\"\"]"
            pane.call("window.pdfAndroidSaved&&window.pdfAndroidSaved(\(ok),\(q)[0])")
        }
        switch type {
        case "print":
            files.printPage(pane.web, name: pane.tool?.title ?? "Trivedi") { [weak pane] in
                pane?.call("window.dispatchEvent(new Event('afterprint'))")
            }
        case "printHtml": if pane.kind == .ai, let h = m["html"] as? String { files.printHTML(h, name: "TrivediAI") }
        case "copy": UIPasteboard.general.string = text
        case "shareText": if !text.isEmpty { files.share([text]) }
        case "noSpeech":
            problem = "The iPhone's voice typing is not available here. Tap the microphone again to record for the AI computer."
            pane.web.reload()
        case "report": asking = .report(String(text.prefix(1500)))
        case "lock": setLock((m["on"] as? Bool) ?? false)
        case "pdfSave":
            if pdf { if let d = bytes, let u = FileActions.tempFile(name: name, data: d) { files.saveToFiles(u, done: reply) } else { reply(false, "The file could not be read") } }
        case "pdfShare": if pdf, let d = bytes, let u = FileActions.tempFile(name: name, data: d) { files.share([u]) }
        case "pdfPrint": if pdf, let d = bytes { files.printData(d, name: name) }
        default: break
        }
    }

    /// There is no in-app report button on the website, so the app starts an e-mail the person can read and send.
    func report(_ words: String) {
        var c = URLComponents()
        c.scheme = "mailto"
        c.path = Self.supportEmail
        let body = "What was wrong:\n\n\n" + (words.isEmpty ? "" : "The answer:\n" + words + "\n\n") + "App version \(WebPane.version)"
        c.queryItems = [URLQueryItem(name: "subject", value: "Report a TrivediAI answer"), URLQueryItem(name: "body", value: body)]
        guard let url = c.url else { return }
        UIApplication.shared.open(url) { [weak self] ok in
            if !ok { Task { @MainActor in self?.problem = "No e-mail app is set up. Write to \(Self.supportEmail)." } }
        }
    }

    // MARK: - "Open in Trivedi"

    func receive(_ url: URL) {
        guard url.isFileURL else { return }
        let scoped = url.startAccessingSecurityScopedResource()
        defer {
            if scoped { url.stopAccessingSecurityScopedResource() }
            if url.path.contains("/Inbox/") { try? FileManager.default.removeItem(at: url) }
        }
        let size = (try? url.resourceValues(forKeys: [.fileSizeKey]).fileSize) ?? 0
        if size > Logic.maxSharedBytes { problem = "That file is too big to open here (25 MB at most)."; return }
        guard let data = try? Data(contentsOf: url), data.count <= Logic.maxSharedBytes else { problem = "Could not open that file."; return }
        incoming = Incoming(files: [Self.file(url.lastPathComponent, data)])
        if knowAccess { offerIncoming() }           // otherwise after sign-in
    }

    /// A file with its kind; an iPhone photo (HEIC) becomes a JPEG the website can read.
    static func file(_ name: String, _ data: Data) -> Incoming.File {
        let ext = (name as NSString).pathExtension
        if ["heic", "heif"].contains(ext.lowercased()), let jpg = UIImage(data: data)?.jpegData(compressionQuality: 0.92) {
            return Incoming.File(name: (name as NSString).deletingPathExtension + ".jpg", mime: "image/jpeg", data: jpg)
        }
        return Incoming.File(name: name, mime: UTType(filenameExtension: ext)?.preferredMIMEType ?? "application/octet-stream", data: data)
    }

    /// What the Share Extension left for us (nothing when the extension is not part of this build).
    func pickUpShared() {
        guard let got = ShareInbox.shared?.take() else { return }
        if got.tooBig { problem = "That is too big to send here (25 MB at most). Add it with the + button inside the app instead." }
        guard !got.text.isEmpty || !got.files.isEmpty else { return }
        incoming = Incoming(text: got.text, files: got.files.map { Self.file($0.name, $0.data) })
        if knowAccess { offerIncoming() }
    }

    private func offerIncoming() {
        guard let f = incoming else { return }
        let targets = Logic.targets(for: f.files.map(\.name), text: f.text, enabled: enabled)
        if targets.isEmpty { incoming = nil; problem = "No app that can open this is turned on for your account." }
        else if targets.count == 1 { deliver(to: targets[0]) }
        else { asking = .openWith(targets) }
    }

    func dropIncoming() { incoming = nil }

    func deliver(to t: Tool) {
        guard let f = incoming else { return }
        incoming = nil
        open(t)
        guard let p = panes[t] else { return }
        // only the chat page takes a share: not another TrivediAI page (the Code page, say) that may be open
        if t == .ai, let u = p.web.url, u.path != "/ai", u.path != "/ai/" { p.load(t.url) }   // (URL.path drops the last slash)
        Task { await Self.hand(f, to: p, failed: { [weak self] in self?.problem = "The page did not open, so it was not added. Share it again." }) }
    }

    /// Waits until the page is ready, then gives it the files and words.
    static func hand(_ f: Incoming, to p: WebPane, tries: Int = 120, failed: @MainActor () -> Void) async {
        let ready = p.kind == .pdf ? "typeof window.pdfAndroidOpen==='function'" : "!!(window.__trivediShare&&document.getElementById('q')&&(!window.trivediAI||window.trivediAI.ready))"
        for _ in 0..<tries {
            if ((try? await p.web.evaluateJavaScript(ready)) as? Bool) == true {
                let files = f.files.map { ["name": $0.name, "mime": $0.mime, "b64": $0.data.base64EncodedString()] }
                guard let d = try? JSONSerialization.data(withJSONObject: ["text": f.text, "files": files]),
                      let json = String(data: d, encoding: .utf8) else { break }
                if p.kind == .pdf { p.call("(function(s){var f=s.files[0];if(f)window.pdfAndroidOpen(f.name,f.b64)})(\(json))") }
                else { p.call("(function(s){window.__trivediShare(s.text,s.files)})(\(json))") }
                return
            }
            try? await Task.sleep(nanoseconds: 500_000_000)
        }
        failed()
    }

    // MARK: - app lock (Face ID / Touch ID / passcode)

    func setLock(_ on: Bool) {
        let allowed = on && AppAuth.status() == "ok"
        lockOn = allowed
        if !allowed { locked = false }
        defaults.set(allowed, forKey: "applock")
        for p in panes.values { p.setLock(status: AppAuth.status(), on: allowed) }
    }

    func unlock() {
        guard !authBusy else { return }
        authBusy = true
        AppAuth.authenticate(reason: "Unlock Trivedi") { [weak self] ok in
            Task { @MainActor in
                self?.authBusy = false
                if ok { self?.locked = false }
            }
        }
    }

    func phaseChanged(_ p: ScenePhase) {
        switch p {
        case .background: backgroundedAt = Date()
        case .active:
            if started && !demo { pickUpShared() }
            guard let t = backgroundedAt else { return }
            backgroundedAt = nil
            if lockOn && Date().timeIntervalSince(t) > 60 { locked = true; unlock() }
            if knowAccess && Date().timeIntervalSince(t) > 60 { Task { await checkAccess(first: false) } }
        default: break
        }
    }

    // MARK: - made-up screens for pictures (debug builds only; never real books or chats)

    #if DEBUG
    private func showDemo(_ d: String) {
        userName = "Sam Sample"
        enabled = d == "off" ? [.ledger, .pdf] : d == "one" ? [.ai] : Tool.allCases
        knowAccess = true
        entered = false
        gauge = d == "off" ? "" : "Mac: Busy, 1 of 3"
        func stub(_ t: Tool) {
            let p = WebPane(kind: PaneKind(rawValue: t.rawValue)!, host: self)
            panes[t] = p
            if let u = Bundle.main.url(forResource: "demo-\(t.rawValue)", withExtension: "html"),
               let html = try? String(contentsOf: u, encoding: .utf8) {
                p.started = true
                p.web.loadHTMLString(html, baseURL: URL(string: t.url.absoluteString + "demo"))
            }
        }
        switch d {
        case "signin":                                  // the website's real sign-in page (public, nothing is typed)
            knowAccess = false; enabled = []; openSignIn()
        case "ledger", "pdf", "ai", "saved", "one":
            let t: Tool = d == "pdf" ? .pdf : (d == "ai" || d == "one") ? .ai : .ledger
            stub(t); current = t; screen = .tool
            if d == "saved" { saved = SavedFile(url: URL(fileURLWithPath: "/demo/Profit and Loss.xlsx")) }
        case "offline":
            let p = WebPane(kind: .ai, host: self)
            p.started = true; p.loadedOnce = true; p.failed = true
            online = false
            network.cancel()
            panes[.ai] = p; current = .ai; screen = .tool
        case "profile":
            stub(.ledger); screen = .home
            Task { try? await Task.sleep(nanoseconds: 1_500_000_000); showProfile = true }
        case "quickscan", "quickask", "quickreceipt":
            let q: Quick = d == "quickask" ? .ask : d == "quickscan" ? .scan : .receipt
            stub(q.tool); screen = .home
            Task { try? await Task.sleep(nanoseconds: 1_500_000_000); quick(q) }
        default:
            screen = .home
        }
    }
    #endif
}
