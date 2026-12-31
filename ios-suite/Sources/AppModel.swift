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

struct Incoming { let name: String; let mime: String; let data: Data }

@MainActor
final class AppModel: ObservableObject, PaneHost {
    static let signInURL = URL(string: Logic.base + "/signin?next=%2Faccount")!
    static let supportEmail = "atrivedi2508@gmail.com"     // the contact shown on trivedipos.com

    @Published var screen: Screen = .loading
    @Published var enabled: [Tool] = []
    @Published var userName = ""
    @Published var note = ""
    @Published var gauge = ""
    @Published var current: Tool = .ledger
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
    /// The "Apps" list opened by the "Apps" button in TrivediAI's own tabs.
    @Published var showApps = false
    @Published var pageTitle = ""

    var entered = false
    private(set) var online = true
    private var knowAccess = false
    private var checking = false
    private var cameFromTool = false
    private var demo = false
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
        lockOn = defaults.bool(forKey: "applock") && AppAuth.status() == "ok"   // if the passcode was removed, never lock the person out
        if ProcessInfo.processInfo.environment["XCTestConfigurationFilePath"] != nil { return }   // tests make their own pages
        #if DEBUG
        if let d = defaults.string(forKey: "demo") { showDemo(d); return }
        #endif
        if lockOn { locked = true; unlock() }
        await Access.restore()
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
                dropPanes(); defaults.removeObject(forKey: "last")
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
                if incoming != nil { showHome(); offerIncoming() }
                else if let only = Logic.landing(enabled, justSignedIn: justSignedIn) { open(only) }
                else { showHome() }
            } else if screen == .tool && !enabled.contains(current) { showHome() }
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
        dropPanes()
        enabled = []
        knowAccess = false
        openSignIn()
    }

    func signOut() {
        if demo { return }
        Task {
            dropPanes()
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
        page = nil
        if cameFromTool && panes[current] != nil { screen = .tool } else if knowAccess { showHome() } else { screen = .signIn }
    }

    func popupClosed() { popup = nil }

    // MARK: - PaneHost: links

    private func safari(_ url: URL) {
        UIApplication.shared.open(url) { [weak self] ok in
            if !ok { Task { @MainActor in self?.problem = "No app on this device can open that link." } }
        }
    }

    func pane(_ pane: WebPane, follow url: URL, type: WKNavigationType) -> Bool {
        #if DEBUG
        if demo && url.host == "localhost" { return false }          // ci.sh's own copy of the website
        #endif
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
        case "report": asking = .report(String(text.prefix(1500)))
        case "apps":            // only the TrivediAI page on the screen, and only when nothing else is open over it
            if pane.kind == .ai, screen == .tool, panes[current] === pane, popup == nil, preview == nil, asking == nil, !showProfile, !locked {
                dismissKeyboard()
                showApps = true
            }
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
        guard var data = try? Data(contentsOf: url), data.count <= Logic.maxSharedBytes else { problem = "Could not open that file."; return }
        var name = url.lastPathComponent
        var mime = UTType(filenameExtension: url.pathExtension)?.preferredMIMEType ?? "application/octet-stream"
        if ["heic", "heif"].contains(url.pathExtension.lowercased()), let jpg = UIImage(data: data)?.jpegData(compressionQuality: 0.92) {
            data = jpg
            mime = "image/jpeg"
            name = (name as NSString).deletingPathExtension + ".jpg"
        }
        incoming = Incoming(name: name, mime: mime, data: data)
        if knowAccess { offerIncoming() }           // otherwise after sign-in
    }

    private func offerIncoming() {
        guard let f = incoming else { return }
        let targets = Logic.targets(forExtension: (f.name as NSString).pathExtension, enabled: enabled)
        if targets.isEmpty { incoming = nil; problem = "No app that can open this file is turned on for your account." }
        else if targets.count == 1 { deliver(to: targets[0]) }
        else { asking = .openWith(targets) }
    }

    func dropIncoming() { incoming = nil }

    func deliver(to t: Tool) {
        guard let f = incoming else { return }
        incoming = nil
        open(t)
        guard let p = panes[t] else { return }
        Task { await Self.hand(f, to: p, failed: { [weak self] in self?.problem = "The page did not open, so the file was not added. Open it again." }) }
    }

    /// Waits until the page is ready, then gives it the file.
    static func hand(_ f: Incoming, to p: WebPane, tries: Int = 120, failed: @MainActor () -> Void) async {
        let ready = p.kind == .pdf ? "typeof window.pdfAndroidOpen==='function'" : "!!(window.__trivediShare&&document.getElementById('q')&&(!window.trivediAI||window.trivediAI.ready))"
        for _ in 0..<tries {
            if ((try? await p.web.evaluateJavaScript(ready)) as? Bool) == true {
                let file = ["name": f.name, "mime": f.mime, "b64": f.data.base64EncodedString()]
                guard let d = try? JSONSerialization.data(withJSONObject: file), let json = String(data: d, encoding: .utf8) else { break }
                if p.kind == .pdf { p.call("(function(f){window.pdfAndroidOpen(f.name,f.b64)})(\(json))") }
                else { p.call("window.__trivediShare('',[\(json)])") }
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
            guard let t = backgroundedAt else { return }
            backgroundedAt = nil
            if lockOn && Date().timeIntervalSince(t) > 60 { locked = true; showApps = false; unlock() }
            if knowAccess && Date().timeIntervalSince(t) > 60 { Task { await checkAccess(first: false) } }
        default: break
        }
    }

    // MARK: - made-up screens for pictures (debug builds only; never real books or chats)

    #if DEBUG
    func showDemo(_ d: String) {
        demo = true
        userName = "Sam Sample"
        enabled = d == "off" ? [.ledger, .pdf] : d == "one" ? [.ai] : Tool.allCases
        knowAccess = true
        entered = false
        gauge = d == "off" ? "" : "Mac: Busy, 1 of 3"
        func stub(_ t: Tool, page: String? = nil) {
            let p = WebPane(kind: PaneKind(rawValue: t.rawValue)!, host: self)
            panes[t] = p
            if let u = Bundle.main.url(forResource: "demo-\(page ?? t.rawValue)", withExtension: "html"),
               var html = try? String(contentsOf: u, encoding: .utf8) {
                // the website's real tab bar styles (cloud/site/ai/look.css)
                if let c = Bundle.main.url(forResource: "look", withExtension: "css"), let css = try? String(contentsOf: c, encoding: .utf8) {
                    html = html.replacingOccurrences(of: "/*CSS:look*/", with: css)
                }
                p.started = true
                p.web.loadHTMLString(html, baseURL: URL(string: t.url.absoluteString + "demo"))
            }
        }
        watchLayout()
        switch d {
        case "real":                                    // ci.sh's own copy of the real website, with made-up books (demo-server.mjs)
            let t = Tool(rawValue: defaults.string(forKey: "tool") ?? "") ?? .ledger
            WebPane.localSite = true
            let p = WebPane(kind: PaneKind(rawValue: t.rawValue)!, host: self)
            panes[t] = p; current = t; screen = .tool
            if let u = defaults.string(forKey: "at").flatMap(URL.init(string:)) { p.load(u) }
        case "signin":                                  // the website's real sign-in page (public, nothing is typed)
            knowAccess = false; enabled = []; openSignIn()
        case "ledger", "pdf", "ai", "saved", "one":
            let t: Tool = d == "pdf" ? .pdf : (d == "ai" || d == "one") ? .ai : .ledger
            stub(t); current = t; screen = .tool
            if d == "saved" { saved = SavedFile(url: URL(fileURLWithPath: "/demo/Profit and Loss.xlsx")) }
        case "aitabs", "aitabs-apps", "aitabs-offline":  // TrivediAI's page with its own tabs: no "Apps" row; its "Apps" button; no internet
            stub(.ai, page: "aitabs"); current = .ai; screen = .tool
            if d == "aitabs" { break }
            Task {
                try? await Task.sleep(nanoseconds: 2_500_000_000)
                if d == "aitabs-offline" { panes[.ai]?.failed = true }
                else { panes[.ai]?.call("document.querySelector('[data-lkapps]').click()") }
            }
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
    
    /// For ci.sh: writes the window, the page's real size and a mark that is lost when a page is loaded again to Documents/layout.log each
    /// time one of them changes, and runs what is put in Documents/do.js in the open page. That is how folding is checked from outside.
    private func watchLayout() {
        let folder = WebPane.downloadFolder, log = folder.appendingPathComponent("layout.log"), todo = folder.appendingPathComponent("do.js")
        try? FileManager.default.removeItem(at: log)
        let probe = "(function(){var s=document.getElementById('ledgerSidebar'),c=s&&getComputedStyle(s),q=document.getElementById('quickQuery')||document.getElementById('q');window.__mark=window.__mark||String(Math.random()).slice(2,8);return 'page='+innerWidth+'x'+innerHeight+' mark='+window.__mark+' typed='+(q?q.value:'')+' menu='+(s?c.visibility+'/'+c.position:'none')+' wide='+document.documentElement.scrollWidth+' class='+document.documentElement.className.split(' ').join('.')+' money='+(function(){var h=[].filter.call(document.querySelectorAll('#main th.num'),function(e){return e.textContent==='Money in'})[0];return h?Math.round(innerWidth-h.getBoundingClientRect().right):'none'})()})()"
        Task {
            var last = ""
            while true {
                try? await Task.sleep(nanoseconds: 400_000_000)
                guard let w = Presenter.window else { continue }
                let i = w.safeAreaInsets, t = w.traitCollection
                var line = "window=\(Int(w.bounds.width))x\(Int(w.bounds.height)) width=\(t.horizontalSizeClass == .regular ? "regular" : "compact") height=\(t.verticalSizeClass == .regular ? "regular" : "compact") safe=\(Int(i.top)),\(Int(i.left)),\(Int(i.bottom)),\(Int(i.right))"
                if let web = visiblePane?.web {
                    let f = web.convert(web.bounds, to: w)
                    line += " web=\(Int(f.minX)),\(Int(f.minY)),\(Int(f.width))x\(Int(f.height)) scale=\((Double(web.transform.a) * 1000).rounded() / 1000)"
                    if let js = try? String(contentsOf: todo, encoding: .utf8) {
                        try? FileManager.default.removeItem(at: todo)
                        let r = try? await web.evaluateJavaScript(js)
                        line += " did=\(r.map { "\($0)" } ?? "failed")"
                    }
                    line += " " + (((try? await web.evaluateJavaScript(probe)) as? String) ?? "page=?")
                }
                if line == last { continue }
                last = line
                let old = (try? String(contentsOf: log, encoding: .utf8)) ?? ""
                try? (old + line + "\n").write(to: log, atomically: true, encoding: .utf8)
            }
        }
    }
    #endif
}
