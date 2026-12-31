import Foundation

/// The rules of the app with nothing from the screen, so they can be tested (Tests/LogicTests.swift).
/// Same rules and words as the Android app (android-suite SuiteLogic.java); change both together.

/// The three apps inside "Trivedi". Nothing else belongs here.
enum Tool: String, CaseIterable, Identifiable {
    case ledger, pdf, ai

    var id: String { rawValue }
    var title: String {
        switch self {
        case .ledger: return "Ledger Desk"
        case .pdf: return "PdfStudio"
        case .ai: return "TrivediAI"
        }
    }
    var path: String {
        switch self {
        case .ledger: return "/books/"
        case .pdf: return "/pdfstudio/app/"
        case .ai: return "/ai/"
        }
    }
    var line: String {
        switch self {
        case .ledger: return "Bookkeeping and accounts for your business"
        case .pdf: return "Edit, scan and sign PDF files"
        case .ai: return "Your own AI assistant: ask, write and make things"
        }
    }
    var url: URL { URL(string: Logic.base + path)! }
}

/// A Home shortcut. Each presses something that exists in that app's page (the script answers true once it did).
enum Quick: String, CaseIterable, Identifiable {
    case ask, scan, receipt

    var id: String { rawValue }
    var tool: Tool { self == .ask ? .ai : self == .scan ? .pdf : .ledger }
    var title: String { self == .ask ? "Ask TrivediAI" : self == .scan ? "Scan to PDF" : "Scan a receipt" }
    var symbol: String { self == .ask ? "sparkles" : self == .scan ? "viewfinder" : "doc.viewfinder" }
    var script: String {
        switch self {
        case .ask: return "(function(){var a=window.trivediAI;if(a&&a.newChat){a.newChat();a.focusComposer();return true}var n=document.getElementById('new'),q=document.getElementById('q');if(!n||!q)return false;n.click();q.focus();return true})()"
        case .scan: return "(function(){var b=document.querySelector('.mh-nav [data-nav=scan]');if(!b)return false;b.click();return true})()"
        case .receipt: return "(function(){var D=window.ledgerDesk;if(D&&D.ready&&D.scan){D.scan();return true}var L=window.ledgerDeskApp;if(!L||!L.views||!L.views.scan)return false;L.go('scan');return true})()"
        }
    }
}

/// What a page last said about its own tabs. "Showing" is believed at once. "Not showing" waits a moment (PageTabs.wait), because every
/// new page starts with it and TrivediAI's next page says "showing" right after: without the wait the app's row would flash.
struct PageTabs: Equatable {
    static let wait: TimeInterval = 1.2
    private(set) var showing = false
    private var waiting = false
    private var turn = 0

    /// Returns a number to hand to `waited` after the wait, or nil when there is nothing to wait for.
    mutating func said(_ on: Bool) -> Int? {
        if on { showing = true; waiting = false; turn += 1; return nil }
        if !showing || waiting { return nil }          // a second "not showing" does not make the wait longer
        waiting = true
        turn += 1
        return turn
    }

    /// The wait is over. Nothing happens if the page said "showing" meanwhile.
    mutating func waited(_ ticket: Int) { if waiting && ticket == turn { showing = false; waiting = false } }

    /// The page itself is gone (iOS closed it): no wait.
    mutating func gone() { showing = false; waiting = false; turn += 1 }
}

enum Logic {
    static let host = "trivedipos.com"
    static let base = "https://" + host
    static let notTurnedOn = "Not turned on for your account"

    /// Which apps the login has, from the "apps" switches of /api/my-access (aimedia is an older TrivediAI switch).
    static func enabled(books: Bool, pdf: Bool, ai: Bool, aimedia: Bool) -> [Tool] {
        var out: [Tool] = []
        if books { out.append(.ledger) }
        if pdf { out.append(.pdf) }
        if ai || aimedia { out.append(.ai) }
        return out
    }

    /// With exactly one app, open it straight away (Home stays one tap away). Otherwise nil: show Home.
    static func shortcut(_ enabled: [Tool]) -> Tool? { enabled.count == 1 ? enabled[0] : nil }

    /// Where a fresh start goes: a sign-in always ends on Home; a later start with exactly one app opens it.
    static func landing(_ enabled: [Tool], justSignedIn: Bool) -> Tool? { justSignedIn ? nil : shortcut(enabled) }

    /// Tells our own pages they are inside the app (they can leave out their website chrome).
    static func inApp(_ url: URL) -> URL {
        guard url.scheme == "https", isOurHost(url.host), var c = URLComponents(url: url, resolvingAgainstBaseURL: false),
              !url.path.hasPrefix("/api/") else { return url }
        if (c.queryItems ?? []).contains(where: { $0.name == "inapp" }) { return url }
        c.percentEncodedQueryItems = (c.percentEncodedQueryItems ?? []) + [URLQueryItem(name: "inapp", value: "1")]
        return c.url ?? url
    }

    // MARK: - how the window is laid out (never by the kind of device or which way it is turned: only by the room there is)

    /// What the frame around the pages looks like in a window. iPhone Duo open (iOS says "regular" width and height), and an iPad: the apps
    /// down the left side. Every other iPhone, iPhone Duo closed, and half of a shared screen ("compact" width): the bottom row or tabs.
    struct Frame: Equatable {
        let rail: Bool
        let railWidth: CGFloat
        /// iPhone Duo open: wide, but much shorter than any iPad. The rail is slimmer there and pages get a little more room.
        let small: Bool
    }

    static func frame(regularWidth: Bool, window: CGSize) -> Frame {
        let small = regularWidth && min(window.width, window.height) < 700      // the smallest iPad is 744
        return Frame(rail: regularWidth, railWidth: small ? 76 : 92, small: small)
    }

    /// iPhone Duo open and held sideways: Ledger Desk and TrivediAI show their computer layout from about 860 wide, a little more than there
    /// is beside the rail, so the page is drawn slightly smaller (never under 85%). Held upright there is far too little room for it:
    /// the page keeps its normal letters. Everywhere else 1.
    static func pageScale(_ tool: Tool?, page width: CGFloat, frame: Frame) -> CGFloat {
        guard frame.small, tool == .ledger || tool == .ai, width < desktopWidth else { return 1 }
        let scale = (width / desktopWidth * 1000).rounded(.down) / 1000
        return scale < 0.85 ? 1 : scale
    }
    static let desktopWidth: CGFloat = 864

    // MARK: - the "Apps" row under a page

    /// TrivediAI's page shows its own tabs on a phone, with an "Apps" button at the end that opens the app's list (it says so through
    /// window.trivediApp.pageTabs). Only TrivediAI, only on a phone-size window, and not while a screen of the app's own (offline, or the
    /// first "Opening") covers the page: its button could not be reached then.
    static func pageHasApps(open: Tool?, pageTabs: Bool, covered: Bool, phone: Bool) -> Bool {
        open == .ai && pageTabs && !covered && phone
    }

    /// Whether the app's slim "Apps" row shows. switcher: signed in, inside an app, no keyboard. Never two bottom bars, never none.
    static func appsRowShown(switcher: Bool, phone: Bool, pageHasApps: Bool) -> Bool { switcher && phone && !pageHasApps }

    /// A line of the "Apps" list.
    static func switchLine(_ t: Tool, open: Tool?) -> String { t == open ? "\(t.title) (open now)" : t.title }

    static func cardLine(_ t: Tool, on: Bool) -> String { on ? t.line : notTurnedOn }

    /// The shortcuts under the apps on Home, only for apps this login has.
    static func quickActions(_ enabled: [Tool]) -> [Quick] { Quick.allCases.filter { enabled.contains($0.tool) } }

    /// The one or two letters in the round account button ("Sam Sample" = "SS"; nothing usable = "").
    static func initials(_ name: String) -> String {
        let words = name.split(whereSeparator: { $0.isWhitespace })
        guard let first = words.first?.first else { return "" }
        var out = String(first)
        if !name.contains("@"), words.count > 1, let last = words.last?.first { out.append(last) }
        return out.uppercased()
    }

    /// "Good morning, Sam" (no name = no comma).
    static func greeting(hour: Int, name: String?) -> String {
        let hi = hour >= 4 && hour < 12 ? "Good morning" : hour >= 12 && hour < 17 ? "Good afternoon" : "Good evening"
        var first = (name ?? "").split(whereSeparator: { $0.isWhitespace }).first.map(String.init) ?? ""
        if first.count > 24 || first.contains("@") { first = "" }
        return first.isEmpty ? hi : hi + ", " + first
    }

    /// The line about the AI computer, from /api/tai/load.
    static func gaugeLine(online: Bool, state: String, busy: Int, max: Int) -> String {
        if !online { return "Mac: Off" }
        if state == "full" { return "Mac: Full, you would wait in line" }
        if state == "busy" { return "Mac: Busy, \(Swift.max(0, busy)) of \(Swift.max(1, max))" }
        return "Mac: Ready"
    }

    // MARK: - where a link goes

    enum Kind: Equatable {
        case tool       // a page of one of the three apps
        case signIn     // the sign-in / sign-up page
        case home       // the website's front page
        case account    // My account, delete account, privacy pages: shown inside, on their own screen
        case inside     // files and data of the three apps (/api/..., blob:, data:, about:): load where it is
        case browser    // anything else on the web, e-mail and phone links: Safari or the phone's own apps
        case block      // schemes we never follow (file:, javascript: ...)
    }

    struct Route: Equatable {
        let kind: Kind
        let tool: Tool?
        init(_ kind: Kind, _ tool: Tool? = nil) { self.kind = kind; self.tool = tool }
    }

    static func isOurHost(_ h: String?) -> Bool {
        guard let x = h?.lowercased() else { return false }
        return x == host || x == "www." + host
    }

    static func route(_ url: String?) -> Route {
        guard let url = url, let colon = url.firstIndex(of: ":"), colon != url.startIndex else { return Route(.block) }
        let scheme = url[..<colon].lowercased()
        if scheme == "blob" || scheme == "data" || scheme == "about" { return Route(.inside) }
        if ["mailto", "tel", "sms", "geo", "maps", "http"].contains(scheme) { return Route(.browser) }
        if scheme != "https" { return Route(.block) }
        var rest = url[url.index(after: colon)...]
        if !rest.hasPrefix("//") { return Route(.block) }
        rest = rest.dropFirst(2)
        let end = rest.firstIndex(where: { "/?#\\".contains($0) }) ?? rest.endIndex
        var h = String(rest[..<end])
        if h.hasSuffix(":443") { h = String(h.dropLast(4)) }
        if !isOurHost(h) { return Route(.browser) }           // another site, or a look-alike (user@host, other ports)
        let tail = rest[end...]
        var p = String(tail[..<(tail.firstIndex(where: { $0 == "?" || $0 == "#" }) ?? tail.endIndex)])
        let low = p.lowercased()
        if low.contains("\\") || low.contains("%2e") || low.contains("%2f") || low.contains("%5c")
            || (low + "/").contains("/../") || (low + "/").contains("/./") { return Route(.browser) }
        if p.count > 1 && p.hasSuffix("/") { p = String(p.dropLast()) }
        if p.isEmpty || p == "/" { return Route(.home) }
        if ["/signin", "/signup", "/books/login", "/books/invite"].contains(p) { return Route(.signIn) }
        if ["/account", "/delete-account", "/trivedi-privacy", "/pdfstudio-privacy", "/ai/privacy", "/ai-privacy"].contains(p) { return Route(.account) }
        if p == "/ai/android" { return Route(.browser) }
        func under(_ root: String) -> Bool { p == root || p.hasPrefix(root + "/") }
        if under("/books") { return Route(.tool, .ledger) }
        if under("/pdfstudio") { return Route(.tool, .pdf) }
        if under("/ai") { return Route(.tool, .ai) }
        if under("/api") { return Route(.inside) }
        return Route(.browser)   // Hotel Desk, Store POS, the download page and the rest are not part of this app
    }

    // MARK: - names for downloaded files

    static func extensionFor(_ mime: String?) -> String {
        let m = (mime ?? "").lowercased().split(separator: ";").first.map { $0.trimmingCharacters(in: .whitespaces) } ?? ""
        let map = [
            "application/pdf": ".pdf", "text/csv": ".csv", "text/plain": ".txt", "text/html": ".html",
            "image/png": ".png", "image/jpeg": ".jpg", "image/webp": ".webp", "image/gif": ".gif", "image/svg+xml": ".svg",
            "video/mp4": ".mp4", "video/webm": ".webm", "video/quicktime": ".mov", "audio/mpeg": ".mp3", "audio/wav": ".wav",
            "application/zip": ".zip", "application/json": ".json", "application/msword": ".doc", "application/vnd.ms-excel": ".xls",
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": ".xlsx",
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document": ".docx",
            "application/vnd.openxmlformats-officedocument.presentationml.presentation": ".pptx",
        ]
        return map[m] ?? ""
    }

    /// A safe file name: the given one, else the last part of the address, else "Trivedi file"; no folders or odd
    /// characters, not hidden, not too long, and with the right ending for its kind.
    static func fileName(_ suggested: String?, url: String?, mime: String?) -> String {
        func blank(_ s: String) -> Bool { s.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }
        var n = suggested ?? ""
        // WebKit calls a file made in the page "Unknown" when the page gave no name
        if n == "Unknown" { n = "" }
        if blank(n), let url = url, url.hasPrefix("https://") {
            let u = url.split(whereSeparator: { $0 == "?" || $0 == "#" }).first.map(String.init) ?? ""
            n = u.components(separatedBy: "/").last ?? ""
            if !n.contains(".") { n = "" }                      // "/api/tai/file" is not a name
        }
        if blank(n) { n = "Trivedi file" }
        n = n.components(separatedBy: CharacterSet(charactersIn: "/\\")).last ?? ""
        n = n.replacingOccurrences(of: "[\\x00-\\x1f\\x7f:*?\"<>|]", with: "_", options: .regularExpression).trimmingCharacters(in: .whitespaces)
        while n.hasPrefix(".") { n.removeFirst() }
        if n.isEmpty { n = "Trivedi file" }
        let ext = extensionFor(mime)
        func ending(_ s: String) -> String {
            s.range(of: "\\.[A-Za-z0-9]{1,5}$", options: .regularExpression).map { String(s[$0]) } ?? ""
        }
        if (ending(n).isEmpty || n.hasPrefix(ending(n))) && !ext.isEmpty { n += ext }
        if n.count > 100 {
            let e = ending(n)
            n = String(n.prefix(100 - e.count)).trimmingCharacters(in: .whitespaces) + e
        }
        return n
    }

    /// "Report.pdf", then "Report (2).pdf" ... so a download never writes over an earlier one.
    static func freeName(_ name: String, taken: (String) -> Bool) -> String {
        if !taken(name) { return name }
        let ext = (name as NSString).pathExtension
        let stem = (name as NSString).deletingPathExtension
        var i = 2
        while true {
            let next = ext.isEmpty ? "\(stem) (\(i))" : "\(stem) (\(i)).\(ext)"
            if !taken(next) { return next }
            i += 1
        }
    }

    // MARK: - files opened from other apps ("Open in Trivedi")

    static let maxSharedBytes = 25 * 1024 * 1024
    private static let pictureEndings = ["jpg", "jpeg", "png", "heic", "heif", "webp", "gif"]

    /// Which of the person's apps can take this file. Two = ask which one.
    static func targets(forExtension ext: String, enabled: [Tool]) -> [Tool] {
        let e = ext.lowercased()
        var t: [Tool] = []
        if e == "pdf" || pictureEndings.contains(e) { t.append(.pdf) }
        t.append(.ai)
        return t.filter(enabled.contains)
    }
}
