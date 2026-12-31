import XCTest
import WebKit
import SwiftUI
import Combine
@testable import Trivedi

/// The web side, with made-up pages served as if from trivedipos.com: the helper script, downloads, sharing in.
@MainActor
final class WebTests: XCTestCase {
    final class Spy: PaneHost {
        var messages: [[String: Any]] = []
        var files: [URL] = []
        var failures = 0
        var online = true
        func pane(_ pane: WebPane, follow url: URL, type: WKNavigationType) -> Bool { false }
        func pane(_ pane: WebPane, message: [String: Any]) { messages.append(message) }
        func pane(_ pane: WebPane, saved file: URL) { files.append(file) }
        func paneDownloadFailed(_ pane: WebPane) { failures += 1 }
        func pane(_ pane: WebPane, newWindow configuration: WKWebViewConfiguration, for action: WKNavigationAction) -> WKWebView? { nil }
        func paneClosed(_ pane: WebPane) {}
        func paneFinished(_ pane: WebPane) {}
    }

    private var window: UIWindow?

    private func page(_ kind: PaneKind, _ body: String, _ spy: Spy, path: String? = nil) async throws -> WebPane {
        let p = WebPane(kind: kind, host: spy)
        let w = UIWindow(frame: CGRect(x: 0, y: 0, width: 390, height: 700))
        let v = UIViewController()
        v.view.addSubview(p.web)
        w.rootViewController = v
        w.makeKeyAndVisible()
        window = w
        p.web.loadHTMLString("<!doctype html><meta charset=utf-8><body>\(body)", baseURL: URL(string: "https://trivedipos.com/\(path ?? (kind == .pdf ? "pdfstudio/app/" : kind == .ai ? "ai/" : "books/"))")!)
        // the first page of a run also starts the simulator's web engine, which took over 15 seconds on a busy GitHub Mac (Dec 31 2026)
        try await until("page", seconds: 60) { p.loadedOnce && !p.web.isLoading }
        return p
    }

    private func until(_ what: String = "", seconds: Int = 15, _ ok: () -> Bool) async throws {
        for _ in 0..<(seconds * 10) {
            if ok() { return }
            try await Task.sleep(nanoseconds: 100_000_000)
        }
        XCTFail("waited too long \(what)")
    }

    private func js(_ p: WebPane, _ code: String) async throws -> String {
        let r = try await p.web.evaluateJavaScript("String(\(code))")
        return r as? String ?? ""
    }

    func testHelperPerApp() async throws {
        let spy = Spy()
        let ledger = try await page(.ledger, "<div data-account-bar id=a>x</div>", spy)
        let hidden = try await js(ledger, "getComputedStyle(document.getElementById('a')).display")
        XCTAssertEqual(hidden, "none")
        let none = try await js(ledger, "typeof window.PdfIOS")
        XCTAssertEqual(none, "undefined")
        _ = try await js(ledger, "window.print()")
        try await until("print") { spy.messages.contains { $0["t"] as? String == "print" } }
        let pdf = try await page(.pdf, "", spy)
        let calls = try await js(pdf, "['saveFile','shareFile','printPdf','takeOpenedFile','biometricStatus','setAppLock','getAppLock'].every(n=>typeof window.PdfIOS[n]==='function')")
        XCTAssertEqual(calls, "true")
        let ua = try await js(pdf, "navigator.userAgent")
        XCTAssertTrue(ua.contains("PdfStudioIOS/"), ua)
        _ = try await js(pdf, "window.PdfIOS.saveFile('a.pdf','aGk=')")
        try await until("save") { spy.messages.contains { $0["t"] as? String == "pdfSave" } }
    }

    func testDownloadsMadeInThePage() async throws {
        let spy = Spy()
        let p = try await page(.ai, "", spy)
        // the two ways our pages save: a link added to the page (TrivediAI, Ledger Desk CSV) and one never added (Ledger Desk Excel)
        _ = try await js(p, "(function(){var a=document.createElement('a');a.href=URL.createObjectURL(new Blob(['a,b'],{type:'text/csv'}));a.download='suite-test.csv';document.body.appendChild(a);a.click();a.remove();return 1})()")
        try await until("attached link") { spy.files.count == 1 }
        _ = try await js(p, "(function(){var a=document.createElement('a');a.href=URL.createObjectURL(new Blob(['xx'],{type:'application/pdf'}));a.download='suite-test.pdf';a.click();return 1})()")
        try await until("detached link") { spy.files.count == 2 }
        _ = try await js(p, "(function(){var a=document.createElement('a');a.href='data:image/png;base64,iVBORw0KGgo=';a.download='suite-test.png';a.click();return 1})()")
        try await until("data link") { spy.files.count == 3 }
        XCTAssertEqual(spy.files.map { $0.pathExtension }, ["csv", "pdf", "png"])
        XCTAssertEqual(try? String(contentsOf: spy.files[0], encoding: .utf8), "a,b")
        XCTAssertTrue(spy.files[0].lastPathComponent.hasPrefix("suite-test"))
        XCTAssertEqual(spy.failures, 0)
        spy.files.forEach { try? FileManager.default.removeItem(at: $0) }
    }

    func testFileHandedToTrivediAIAndPdfStudio() async throws {
        let spy = Spy()
        let ai = try await page(.ai, "<textarea id=q></textarea><input type=file id=file multiple><script>window.got='';document.getElementById('file').onchange=function(){window.got=[].map.call(this.files,f=>f.name+':'+f.size+':'+f.type).join(',')}</script>", spy)
        await AppModel.hand(Incoming(name: "note.txt", mime: "text/plain", data: Data("hello".utf8)), to: ai, tries: 20) { XCTFail("not handed over") }
        try await Task.sleep(nanoseconds: 300_000_000)
        let got = try await js(ai, "window.got")
        XCTAssertEqual(got, "note.txt:5:text/plain")
        let pdf = try await page(.pdf, "<script>window.got='';window.pdfAndroidOpen=function(n,b){window.got=n+':'+b}</script>", spy)
        await AppModel.hand(Incoming(name: "a b.pdf", mime: "application/pdf", data: Data("hi".utf8)), to: pdf, tries: 20) { XCTFail("not handed over") }
        try await Task.sleep(nanoseconds: 300_000_000)
        let opened = try await js(pdf, "window.got")
        XCTAssertEqual(opened, "a b.pdf:aGk=")
    }

    func testBackAsksThePageFirst() async throws {
        let p = try await page(.ledger, "<script>window.closed_=0;window.ledgerDesk={ready:true,back:function(){window.closed_++;return true}}</script>", Spy())
        p.goBack()
        try await Task.sleep(nanoseconds: 500_000_000)
        let n = try await js(p, "window.closed_")
        XCTAssertEqual(n, "1")
        let ai = try await page(.ai, "<script>window.trivediAI={back:function(){return false}}</script>", Spy())
        let none = try await js(ai, "window.__trivediBack()")
        XCTAssertEqual(none, "false")
    }

    // MARK: - TrivediAI's own tabs and the app's "Apps" row

    func testTheTwoCallsOnlyForTrivediAI() async throws {
        let spy = Spy()
        let ai = try await page(.ai, "", spy)
        let calls = try await js(ai, "[typeof trivediApp.showApps,typeof trivediApp.pageTabs,trivediApp.platform,__trivediTabs()].join()")
        XCTAssertEqual(calls, "function,function,ios,false")
        _ = try await js(ai, "trivediApp.showApps('ignored')")
        try await until("apps") { spy.messages.contains { $0["t"] as? String == "apps" && $0.count == 1 } }
        _ = try await js(ai, "trivediApp.pageTabs('yes')")
        try await Task.sleep(nanoseconds: 300_000_000)
        XCTAssertFalse(ai.pageTabs.showing, "only true counts")
        _ = try await js(ai, "trivediApp.pageTabs(true)")
        try await until("tabs") { ai.pageTabs.showing }
        for kind in [PaneKind.ledger, .pdf, .page] {
            let p = try await page(kind, "", spy)
            let none = try await js(p, "[typeof trivediApp.showApps,typeof trivediApp.pageTabs,typeof window.__trivediTabs].join()")
            XCTAssertEqual(none, "undefined,undefined,undefined", kind.rawValue)
            _ = try await js(p, "webkit.messageHandlers.trivedi.postMessage({t:'tabs',on:true})")
            try await Task.sleep(nanoseconds: 300_000_000)
            XCTAssertFalse(p.pageTabs.showing, kind.rawValue)
        }
    }

    /// A frame inside the page (a preview the AI made) can neither open the list nor take the row away.
    func testAFrameInsideThePageIsNotHeard() async throws {
        let spy = Spy()
        let say = "webkit.messageHandlers.trivedi.postMessage"
        let p = try await page(.ai, "<iframe srcdoc=\"<script>\(say)({t:'apps'});\(say)({t:'tabs',on:true});parent.sent=1</script>\"></iframe>", spy)
        let sent = try await js(p, "window.sent")
        XCTAssertEqual(sent, "1")
        try await Task.sleep(nanoseconds: 500_000_000)
        XCTAssertFalse(p.pageTabs.showing)
        XCTAssertFalse(spy.messages.contains { $0["t"] as? String == "apps" })
    }

    func testEachNewPageStartsWithoutTabs() async throws {
        let site = URL(string: "https://trivedipos.com/ai/")!
        let p = try await page(.ai, "<script>trivediApp.pageTabs(true)</script>", Spy())
        try await until("tabs") { p.pageTabs.showing }
        // the next page has tabs too: never "gone" in between, so the row does not flash
        var went = false
        let watch = p.$pageTabs.sink { if !$0.showing { went = true } }
        p.web.loadHTMLString("<!doctype html><title>two</title><body><script>trivediApp.pageTabs(true)</script>", baseURL: site)
        try await until("second page") { p.web.title == "two" }
        try await Task.sleep(nanoseconds: 2_000_000_000)
        XCTAssertFalse(went)
        // a page brought back by "back" does not say it again: the app asks it
        p.webView(p.web, didCommit: nil)
        p.webView(p.web, didFinish: nil)
        try await Task.sleep(nanoseconds: 2_000_000_000)
        XCTAssertFalse(went)
        watch.cancel()
        // a page that says nothing (an older website): the row is back
        p.web.loadHTMLString("<!doctype html><title>old</title><body>", baseURL: site)
        try await until("row back") { p.web.title == "old" && !p.pageTabs.showing }
    }

    /// The real screen, measured: TrivediAI's page is as tall as the screen allows while its tabs show, and shorter by the row otherwise.
    func testOneBottomBarOnTheScreen() async throws {
        let model = AppModel()
        model.showDemo("aitabs")
        let scene = try XCTUnwrap(UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first)
        let w = UIWindow(windowScene: scene)
        w.rootViewController = UIHostingController(rootView: RootView(model: model))
        w.makeKeyAndVisible()
        window = w
        let ai = try XCTUnwrap(model.panes[.ai])
        func bottom() -> CGFloat { ai.web.convert(ai.web.bounds, to: w).maxY }
        let safe = w.bounds.height - w.safeAreaInsets.bottom
        XCTAssertGreaterThan(w.safeAreaInsets.bottom, 0, "a phone with a home line")
        func noRow() -> Bool { abs(bottom() - safe) < 2 }
        func row() -> Bool { bottom() < safe - 40 && bottom() > safe - 60 }

        try await until("no row, \(bottom()) of \(safe)") { ai.pageTabs.showing && noRow() }
        // the page itself hears of its new height a moment after the app gave it
        var gap = ""
        for _ in 0..<50 where gap != "0" {
            gap = try await js(ai, "Math.round(innerHeight-document.getElementById('lktabs').getBoundingClientRect().bottom)")
            if gap != "0" { try await Task.sleep(nanoseconds: 100_000_000) }
        }
        XCTAssertEqual(gap, "0", "the page's tabs sit at its bottom")

        // its "Apps" button opens the list
        _ = try await js(ai, "document.querySelector('[data-lkapps]').click()")
        try await until("the list") { model.showApps && w.rootViewController?.presentedViewController != nil }
        model.showApps = false
        try await until("the list closed") { w.rootViewController?.presentedViewController == nil }

        // the tabs go: the row waits a moment, then shows; the tabs come back: it goes
        _ = try await js(ai, "trivediApp.pageTabs(false)")
        try await Task.sleep(nanoseconds: 500_000_000)
        XCTAssertTrue(noRow(), "no flash")
        try await until("row back") { row() }
        _ = try await js(ai, "trivediApp.pageTabs(true)")
        try await until("row gone") { noRow() }

        // the offline screen covers the page: the row is there
        ai.failed = true
        try await until("row over offline") { row() }
        ai.failed = false
        try await until("row gone again") { noRow() }

        // asked for while TrivediAI is not the screen: nothing opens
        model.showHome()
        model.pane(ai, message: ["t": "apps"])
        XCTAssertFalse(model.showApps)
        model.open(.ai)
        model.locked = true
        model.pane(ai, message: ["t": "apps"])
        XCTAssertFalse(model.showApps, "not over the lock")
    }

    /// The real screen in windows the size of an iPhone Duo: closed, open sideways, open upright, half of the open screen, and back.
    /// The page is never loaded again, what was typed stays, and it always hears its real size. (duo-ci.sh does the same on the real simulator.)
    func testOpeningAndClosingWhileInUse() async throws {
        guard #available(iOS 17.0, *) else { return }
        let model = AppModel()
        model.showDemo("ledger")
        let scene = try XCTUnwrap(UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first)
        let w = UIWindow(windowScene: scene)
        w.rootViewController = UIHostingController(rootView: RootView(model: model))
        w.makeKeyAndVisible()
        window = w
        let web = try XCTUnwrap(model.panes[.ledger]).web
        try await until("page", seconds: 60) { model.panes[.ledger]?.loadedOnce == true && !web.isLoading }
        let typed = "(function(){var t=document.createElement('textarea');t.id='kept';document.body.appendChild(t);t.value='half a sentence';return 1})()"
        _ = try await web.evaluateJavaScript(typed)

        func check(_ name: String, _ width: CGFloat, _ height: CGFloat, regular: Bool) async throws {
            w.traitOverrides.horizontalSizeClass = regular ? .regular : .compact
            w.frame = CGRect(x: 0, y: 0, width: width, height: height)
            let safe = w.safeAreaInsets
            let room = width - safe.left - safe.right - (regular ? 76 : 0)
            func shown() -> CGRect { web.convert(web.bounds, to: w) }
            try await until("\(name): the page gets \(room), has \(shown())") { abs(shown().width - room) < 1 }
            let left = shown().minX - safe.left
            XCTAssertEqual(left, regular ? 76 : 0, accuracy: 1, "\(name): the rail")
            let scale = Logic.pageScale(.ledger, page: room, frame: Logic.frame(regularWidth: regular, window: w.bounds.size))
            // what the page hears, once it has settled: the same right answer for a whole second
            var hears = 0.0, steady = 0
            for _ in 0..<80 where steady < 10 {
                hears = ((try await web.evaluateJavaScript("document.documentElement.clientWidth===innerWidth?innerWidth:-1")) as? Double) ?? 0
                steady = abs(hears - Double(room / scale)) <= 2 ? steady + 1 : 0
                try await Task.sleep(nanoseconds: 100_000_000)
            }
            XCTAssertEqual(steady, 10, "\(name): the page's own idea of its width is \(hears), should be \(room / scale)")
            let kept = try await web.evaluateJavaScript("(document.getElementById('kept')||{}).value||'lost'") as? String
            XCTAssertEqual(kept, "half a sentence", name)
        }
        /// The "Apps" row under the page: the page ends above it.
        func row() -> Bool { let gap = w.bounds.height - w.safeAreaInsets.bottom - web.convert(web.bounds, to: w).maxY; return gap > 40 && gap < 60 }
        func keyboard(_ height: CGFloat) {
            NotificationCenter.default.post(name: UIResponder.keyboardWillShowNotification, object: nil,
                                            userInfo: [UIResponder.keyboardFrameEndUserInfoKey: NSValue(cgRect: CGRect(x: 0, y: 5000, width: 466, height: height))])
        }
        try await check("closed", 466, 678, regular: false)
        try await until("the row, closed") { row() }
        keyboard(0)
        try await Task.sleep(nanoseconds: 400_000_000)
        XCTAssertTrue(row(), "a keyboard with no height is none")
        keyboard(300)
        try await until("the row makes room for the keyboard") { !row() }
        try await check("open sideways", 951, 669, regular: true)
        try await check("open upright", 669, 951, regular: true)
        try await check("half of the open screen", 475, 669, regular: false)
        try await check("open sideways again", 951, 669, regular: true)
        try await check("closed again", 466, 678, regular: false)
        try await until("the row is back, though nobody said that the keyboard went") { row() }
    }

    /// App Store rules: no links or words about other platforms, and no free-trial offer, inside the app.
    func testNoStoreOffersInside() async throws {
        let body = "<a id=a href='/ai/android'>Android app</a><a id=b href='https://github.com/atrivedi85/storepos-updates/releases/download/x.exe'>Desktop app</a>"
            + "<div id=lockTrial>Try free</div><span class=apsub id=c>Your AI assistant. Also an Android app.</span>"
        let p = try await page(.page, body, Spy(), path: "account")
        try await Task.sleep(nanoseconds: 500_000_000)
        let shown = try await js(p, "['a','b','lockTrial'].map(i=>getComputedStyle(document.getElementById(i)).display).join(',')")
        XCTAssertEqual(shown, "none,none,none")
        let words = try await js(p, "document.getElementById('c').textContent")
        XCTAssertEqual(words, "Your AI assistant.")
    }

    func testButtonsUnderAnswers() async throws {
        let spy = Spy()
        let p = try await page(.ai, "<div id=col><div class='msg ai'><div class=bub>Closed Monday.</div><div class=meta></div></div></div><div id=chats></div>", spy)
        try await Task.sleep(nanoseconds: 500_000_000)
        let labels = try await js(p, "[].map.call(document.querySelectorAll('.tvact'),b=>b.textContent).join(',')")
        XCTAssertEqual(labels, "Copy,Share,Report,Ask again")
        _ = try await js(p, "document.querySelectorAll('.tvact')[2].click()")
        try await until("report") { spy.messages.contains { $0["t"] as? String == "report" && $0["text"] as? String == "Closed Monday." } }
    }

    /// What the iOS web view can do by itself: recorded for TRIVEDIAI-PARITY.md.
    func testWhatTheWebViewCanDo() async throws {
        let p = try await page(.ai, "", Spy())
        let can = try await js(p, "JSON.stringify({speak:'speechSynthesis' in window, speechTyping:!!(window.SpeechRecognition||window.webkitSpeechRecognition), mic:!!(navigator.mediaDevices&&navigator.mediaDevices.getUserMedia), recorder:'MediaRecorder' in window, clipboard:!!navigator.clipboard, dataTransfer:typeof DataTransfer})")
        print("WEBVIEW-CAN \(can)")
        XCTAssertTrue(can.contains("\"speak\":true"), can)
        XCTAssertTrue(can.contains("\"mic\":true"), can)
    }

    func testAccessAnswer() {
        let a = Access.parse(Data(#"{"user":{"name":"Sam Sample","email":"s@example.com"},"apps":{"books":true,"pdf":false,"ai":true,"hotel":true}}"#.utf8))
        XCTAssertEqual(a?.name, "Sam Sample")
        XCTAssertEqual(a?.apps, [.ledger, .ai])
        XCTAssertNil(Access.parse(Data(#"{"error":"Please sign in again."}"#.utf8)))
    }
}
