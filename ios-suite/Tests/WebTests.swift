import XCTest
import WebKit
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
        var nothingBack = 0
        func paneNothingBack(_ pane: WebPane) { nothingBack += 1 }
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
        try await until { p.loadedOnce && !p.web.isLoading }
        return p
    }

    private func until(_ what: String = "", _ ok: () -> Bool) async throws {
        for _ in 0..<150 {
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
