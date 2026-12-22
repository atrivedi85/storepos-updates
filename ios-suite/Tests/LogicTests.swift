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

/// Added with the screen tests: the test address, downloads' names, and what "Share into Trivedi" hands over.
final class SharingAndTestAddressTests: XCTestCase {
    func testOnlyADebugBuildCanBePointedElsewhere() {
        XCTAssertEqual(Logic.baseAddress(testBase: "https://localhost", debug: true), "https://localhost")
        XCTAssertEqual(Logic.baseAddress(testBase: "https://localhost", debug: false), "https://trivedipos.com")     // Release ignores it
        XCTAssertEqual(Logic.baseAddress(testBase: "https://evil.example", debug: true), "https://trivedipos.com")
        XCTAssertEqual(Logic.baseAddress(testBase: nil, debug: true), "https://trivedipos.com")
        XCTAssertEqual(Logic.base, "https://trivedipos.com")     // the tests themselves run with nothing set
    }

    func testLongEndingsAreKept() {
        XCTAssertEqual(Logic.fileName("books.ldbackup", url: nil, mime: "application/json"), "books.ldbackup")
        XCTAssertEqual(Logic.fileName("notes.json", url: nil, mime: "application/json"), "notes.json")
    }

    func testWhereASharedThingCanGo() {
        let all = Tool.allCases
        XCTAssertEqual(Logic.targets(for: ["a.pdf"], text: "", enabled: all), [.pdf, .ai])
        XCTAssertEqual(Logic.targets(for: ["a.pdf", "b.jpg"], text: "", enabled: all), [.ai])
        XCTAssertEqual(Logic.targets(for: [], text: "hello", enabled: all), [.ai])
        XCTAssertEqual(Logic.targets(for: [], text: "hello", enabled: [.ledger, .pdf]), [])
    }

    func testShareInbox() {
        let box = ShareInbox(folder: FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString))
        XCTAssertNil(box.take())
        XCTAssertTrue(box.put(text: "https://example.com", files: [("../../x.jpg", Data("one".utf8)), ("b.pdf", Data("two".utf8))]))
        let got = box.take()
        XCTAssertEqual(got?.text, "https://example.com")
        XCTAssertEqual(got?.files.map(\.name), ["x.jpg", "b.pdf"])
        XCTAssertEqual(got?.files.first?.data, Data("one".utf8))
        XCTAssertNil(box.take(), "taken once, then gone")
        XCTAssertFalse(box.put(text: "", files: []))
        XCTAssertFalse(box.put(text: "", files: [("big", Data(count: ShareInbox.maxBytes + 1))]))
        XCTAssertNil(box.take())
        XCTAssertTrue(box.put(text: "old", files: []))
        XCTAssertNil(box.take(now: Date().addingTimeInterval(ShareInbox.maxAge + 60)))
    }
}
