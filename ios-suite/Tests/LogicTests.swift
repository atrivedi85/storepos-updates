import XCTest
@testable import Trivedi

final class LogicTests: XCTestCase {
    let all = Logic.enabled(books: true, pdf: true, ai: true, aimedia: false)

    func testWhichCardsShow() {
        XCTAssertEqual(all, [.ledger, .pdf, .ai])
        XCTAssertEqual(Logic.enabled(books: false, pdf: true, ai: true, aimedia: true), [.pdf, .ai])
        XCTAssertEqual(Logic.enabled(books: true, pdf: false, ai: false, aimedia: false), [.ledger])
        XCTAssertEqual(Logic.enabled(books: false, pdf: false, ai: false, aimedia: true), [.ai])
        XCTAssertEqual(Logic.enabled(books: false, pdf: false, ai: false, aimedia: false), [])
        XCTAssertEqual(Tool.allCases.count, 3)
        XCTAssertEqual(Logic.cardLine(.pdf, on: false), "Not turned on for your account")
        XCTAssertEqual(Logic.cardLine(.pdf, on: true), Tool.pdf.line)
    }

    func testOneAppShortcut() {
        XCTAssertEqual(Logic.shortcut([.pdf]), .pdf)
        XCTAssertNil(Logic.shortcut(all))
        XCTAssertNil(Logic.shortcut([.ledger, .pdf]))
        XCTAssertNil(Logic.shortcut([]))
    }

    func testSignInEndsOnHome() {
        XCTAssertNil(Logic.landing([.ledger], justSignedIn: true))
        XCTAssertNil(Logic.landing(all, justSignedIn: true))
        XCTAssertEqual(Logic.landing([.ledger], justSignedIn: false), .ledger)
        XCTAssertNil(Logic.landing(all, justSignedIn: false))
    }

    func testInAppMark() {
        func m(_ s: String) -> String { Logic.inApp(URL(string: s)!).absoluteString }
        XCTAssertEqual(m("https://trivedipos.com/ai/"), "https://trivedipos.com/ai/?inapp=1")
        XCTAssertEqual(m("https://trivedipos.com/signin?next=%2Faccount"), "https://trivedipos.com/signin?next=%2Faccount&inapp=1")
        XCTAssertEqual(m("https://trivedipos.com/books/?inapp=1"), "https://trivedipos.com/books/?inapp=1")
        XCTAssertEqual(m("https://trivedipos.com/api/tai/file?job=1"), "https://trivedipos.com/api/tai/file?job=1")
        XCTAssertEqual(m("https://example.com/"), "https://example.com/")
    }

    func testGreetingAndGauge() {
        XCTAssertEqual(Logic.greeting(hour: 8, name: "Sam Sample"), "Good morning, Sam")
        XCTAssertEqual(Logic.greeting(hour: 13, name: "Sam"), "Good afternoon, Sam")
        XCTAssertEqual(Logic.greeting(hour: 22, name: ""), "Good evening")
        XCTAssertEqual(Logic.greeting(hour: 2, name: nil), "Good evening")
        XCTAssertEqual(Logic.greeting(hour: 9, name: "sam@example.com"), "Good morning")
        XCTAssertEqual(Logic.gaugeLine(online: false, state: "free", busy: 0, max: 3), "Mac: Off")
        XCTAssertEqual(Logic.gaugeLine(online: true, state: "free", busy: 0, max: 3), "Mac: Ready")
        XCTAssertEqual(Logic.gaugeLine(online: true, state: "busy", busy: 2, max: 3), "Mac: Busy, 2 of 3")
        XCTAssertEqual(Logic.gaugeLine(online: true, state: "full", busy: 3, max: 3), "Mac: Full, you would wait in line")
    }

    private func goes(_ url: String?, _ kind: Logic.Kind, _ tool: Tool? = nil, line: UInt = #line) {
        XCTAssertEqual(Logic.route(url), Logic.Route(kind, tool), url ?? "nil", line: line)
    }

    func testWhatStaysInside() {
        for t in Tool.allCases { goes(t.url.absoluteString, .tool, t) }
        goes("https://trivedipos.com/books", .tool, .ledger)
        goes("https://trivedipos.com/pdfstudio/app/?x=1#y", .tool, .pdf)
        goes("https://www.trivedipos.com/ai/code", .tool, .ai)
        goes("https://trivedipos.com:443/ai/", .tool, .ai)
        goes("https://trivedipos.com/signin?next=%2Faccount", .signIn)
        goes("https://trivedipos.com/books/login?signup=1", .signIn)
        goes("https://trivedipos.com/account#people", .account)
        goes("https://trivedipos.com/delete-account", .account)
        goes("https://trivedipos.com/pdfstudio-privacy", .account)
        goes("https://trivedipos.com/ai/privacy", .account)
        goes("https://trivedipos.com/trivedi-privacy", .account)
        goes("https://trivedipos.com/delete-account", .account)
        goes("https://trivedipos.com/", .home)
        goes("https://trivedipos.com/api/tai/file?job=1", .inside)
        goes("blob:https://trivedipos.com/1234", .inside)
        goes("data:text/plain,hi", .inside)
    }

    func testWhatGoesToSafariOrNowhere() {
        for u in ["https://trivedipos.com/hotel/", "https://trivedipos.com/pos/", "https://trivedipos.com/office/", "https://trivedipos.com/download",
                  "https://trivedipos.com/ai/android", "https://trivedipos.com/booksx", "https://trivedipos.com/aix/", "https://google.com/books/",
                  "https://trivedipos.com.evil.example/books/", "https://evil-trivedipos.com/ai/", "https://trivedipos.com@evil.example/ai/",
                  "https://evil.example\\@trivedipos.com/ai/", "https://shop.trivedipos.com/ai/", "https://trivedipos.com:8443/ai/",
                  "https://trivedipos.com/ai/../hotel/", "https://trivedipos.com/ai/%2e%2e/hotel/", "http://trivedipos.com/ai/", "mailto:someone@example.com"] {
            goes(u, .browser)
        }
        goes("file:///var/x", .block)
        goes("intent://scan/#Intent;end", .block)
        goes("javascript:alert(1)", .block)
        goes("", .block)
        goes(nil, .block)
    }

    // MARK: - the layout follows the room, never the kind of device or the way it is turned

    private func frame(_ regular: Bool, _ w: CGFloat, _ h: CGFloat) -> Logic.Frame { Logic.frame(regularWidth: regular, window: CGSize(width: w, height: h)) }

    func testPhonesAndTheClosedDuoKeepTheBottomBar() {
        for (w, h) in [(393.0, 852.0), (440, 956), (956, 440), (466, 678), (678, 466)] {      // iPhones, iPhone Duo closed, both ways up
            let f = frame(false, w, h)
            XCTAssertFalse(f.rail, "\(w) x \(h)")
            XCTAssertFalse(f.small)
            for t in Tool.allCases { XCTAssertEqual(Logic.pageScale(t, page: w, frame: f), 1) }
        }
        XCTAssertFalse(frame(false, 475, 669).rail, "half of the open screen, next to another app")
    }

    func testTheOpenDuoHasTheRailBothWays() {
        for (w, h) in [(951.0, 669.0), (669, 951)] {
            let f = frame(true, w, h)
            XCTAssertTrue(f.rail)
            XCTAssertTrue(f.small)
            XCTAssertEqual(f.railWidth, 76)
        }
    }

    func testIPadsStayAsTheyWere() {
        for (w, h) in [(744.0, 1133.0), (1133, 744), (820, 1180), (1366, 1024), (1024, 1366)] {
            let f = frame(true, w, h)
            XCTAssertEqual(f, Logic.Frame(rail: true, railWidth: 92, small: false), "\(w) x \(h)")
            for t in Tool.allCases { XCTAssertEqual(Logic.pageScale(t, page: w - 92, frame: f), 1) }
        }
    }

    func testPagesGetTheirComputerLayoutOnTheOpenDuo() {
        let open = frame(true, 951, 669)
        for width: CGFloat in [736, 791, 818] {
            for t in [Tool.ledger, .ai] {
                let z = Logic.pageScale(t, page: width, frame: open)
                XCTAssertGreaterThanOrEqual(z, 0.85, "letters stay readable")
                XCTAssertGreaterThan(width / z, 860, "TrivediAI keeps its list of chats open from 861, Ledger Desk its computer look from 821")
            }
            XCTAssertEqual(Logic.pageScale(.pdf, page: width, frame: open), 1)
            XCTAssertEqual(Logic.pageScale(nil, page: width, frame: open), 1)
        }
        XCTAssertEqual(Logic.pageScale(.ledger, page: 900, frame: open), 1, "enough room already")
        XCTAssertEqual(Logic.pageScale(.ledger, page: 669 - 76, frame: frame(true, 669, 951)), 1, "upright: too narrow, so normal letters")
    }

    /// Never two bottom bars in TrivediAI, and never none (the same rules as the Android app's SuiteLogicTest).
    func testAppsRowOrThePagesOwnTabs() {
        func has(_ t: Tool?, tabs: Bool = true, covered: Bool = false, phone: Bool = true) -> Bool { Logic.pageHasApps(open: t, pageTabs: tabs, covered: covered, phone: phone) }
        XCTAssertTrue(has(.ai))
        XCTAssertFalse(has(.ai, tabs: false), "an older website, or its tabs are hidden")
        XCTAssertFalse(has(.ai, covered: true), "our offline screen covers the page's button")
        XCTAssertFalse(has(.ai, phone: false), "a wide window has the rail")
        XCTAssertFalse(has(.ledger))
        XCTAssertFalse(has(.pdf))
        XCTAssertFalse(has(nil))
        XCTAssertTrue(Logic.appsRowShown(switcher: true, phone: true, pageHasApps: false))
        XCTAssertFalse(Logic.appsRowShown(switcher: true, phone: true, pageHasApps: true))
        XCTAssertFalse(Logic.appsRowShown(switcher: false, phone: true, pageHasApps: false), "keyboard up or not signed in")
        XCTAssertFalse(Logic.appsRowShown(switcher: true, phone: false, pageHasApps: false))
        XCTAssertEqual(Logic.switchLine(.ai, open: .ai), "TrivediAI (open now)")
        XCTAssertEqual(Logic.switchLine(.pdf, open: .ai), "PdfStudio")
    }

    func testTabsGoneWaits() {
        var p = PageTabs()
        XCTAssertFalse(p.showing, "a page starts without tabs")
        XCTAssertNil(p.said(false), "nothing to take back")
        XCTAssertNil(p.said(true))
        XCTAssertTrue(p.showing, "showing is believed at once")
        let first = p.said(false)!
        XCTAssertTrue(p.showing, "not showing waits")
        XCTAssertNil(p.said(false), "saying it again does not make the wait longer")
        XCTAssertNil(p.said(true))
        p.waited(first)
        XCTAssertTrue(p.showing, "the next page said showing in time: no flash")
        let second = p.said(false)!
        p.waited(first)
        XCTAssertTrue(p.showing, "an old wait does not count")
        p.waited(second)
        XCTAssertFalse(p.showing)
        _ = p.said(true)
        p.gone()
        XCTAssertFalse(p.showing, "the page was closed by iOS: the row is back at once")
        XCTAssertEqual(PageTabs.wait, 1.2, accuracy: 0.01)
    }

    func testDownloadNames() {
        XCTAssertEqual(Logic.fileName("Profit and Loss.xlsx", url: nil, mime: nil), "Profit and Loss.xlsx")
        XCTAssertEqual(Logic.fileName("chart", url: nil, mime: "image/png"), "chart.png")
        XCTAssertEqual(Logic.fileName("../../etc/passwd", url: nil, mime: "text/plain"), "passwd.txt")
        XCTAssertEqual(Logic.fileName(".hidden.pdf", url: nil, mime: nil), "hidden.pdf")
        XCTAssertEqual(Logic.fileName("a:b*c?.csv", url: nil, mime: "text/csv"), "a_b_c_.csv")
        XCTAssertEqual(Logic.fileName(nil, url: "https://trivedipos.com/files/ad.mp4?job=9", mime: "video/mp4"), "ad.mp4")
        XCTAssertEqual(Logic.fileName(nil, url: "https://trivedipos.com/api/tai/file?job=9", mime: "video/mp4"), "Trivedi file.mp4")
        XCTAssertEqual(Logic.fileName("Unknown", url: "blob:https://trivedipos.com/77", mime: "application/pdf"), "Trivedi file.pdf")
        XCTAssertEqual(Logic.fileName("Smith v. Jones papers", url: nil, mime: "application/pdf"), "Smith v. Jones papers.pdf")
        let long = Logic.fileName(String(repeating: "a", count: 300) + ".pdf", url: nil, mime: nil)
        XCTAssertEqual(long.count, 100)
        XCTAssertTrue(long.hasSuffix(".pdf"))
        XCTAssertEqual(Logic.freeName("a.pdf") { _ in false }, "a.pdf")
        XCTAssertEqual(Logic.freeName("a.pdf") { ["a.pdf", "a (2).pdf"].contains($0) }, "a (3).pdf")
    }

    func testOpenInTrivedi() {
        XCTAssertEqual(Logic.targets(forExtension: "PDF", enabled: all), [.pdf, .ai])
        XCTAssertEqual(Logic.targets(forExtension: "heic", enabled: all), [.pdf, .ai])
        XCTAssertEqual(Logic.targets(forExtension: "docx", enabled: all), [.ai])
        XCTAssertEqual(Logic.targets(forExtension: "pdf", enabled: [.ai]), [.ai])
        XCTAssertEqual(Logic.targets(forExtension: "xlsx", enabled: [.ledger, .pdf]), [])
    }

    func testShortcutsAndInitials() {
        XCTAssertEqual(Logic.quickActions(Tool.allCases), [.ask, .scan, .receipt])
        XCTAssertEqual(Logic.quickActions([.ledger]), [.receipt])
        XCTAssertEqual(Logic.quickActions([.ledger, .pdf]), [.scan, .receipt])
        XCTAssertEqual(Logic.initials("Sam Sample"), "SS")
        XCTAssertEqual(Logic.initials("sam"), "S")
        XCTAssertEqual(Logic.initials("sam@example.com"), "S")
        XCTAssertEqual(Logic.initials("  "), "")
    }
}
