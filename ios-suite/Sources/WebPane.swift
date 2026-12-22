import UIKit
import WebKit

/// What a web page needs from the app around it.
@MainActor
protocol PaneHost: AnyObject {
    /// A main-frame link. true = the app dealt with it, the page must not load it.
    func pane(_ pane: WebPane, follow url: URL, type: WKNavigationType) -> Bool
    func pane(_ pane: WebPane, message: [String: Any])
    func pane(_ pane: WebPane, saved file: URL)
    func paneDownloadFailed(_ pane: WebPane)
    /// Back was asked and the page had nothing to close and no page to go back to.
    func paneNothingBack(_ pane: WebPane)
    func pane(_ pane: WebPane, newWindow configuration: WKWebViewConfiguration, for action: WKNavigationAction) -> WKWebView?
    func paneClosed(_ pane: WebPane)
    func paneFinished(_ pane: WebPane)
    var online: Bool { get }
}

enum PaneKind: String {
    case ledger, pdf, ai, page, gate, popup
    var tool: Tool? { Tool(rawValue: rawValue) }
}

/// WebKit keeps a strong reference to its message handler; this stops that from keeping the page alive forever.
private final class WeakHandler: NSObject, WKScriptMessageHandler {
    weak var target: WKScriptMessageHandler?
    init(_ target: WKScriptMessageHandler) { self.target = target }
    func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage) { target?.userContentController(c, didReceive: m) }
}

/// One web view that stays alive while the person switches between apps.
@MainActor
final class WebPane: NSObject, ObservableObject, Identifiable, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler, WKDownloadDelegate, UIGestureRecognizerDelegate {
    let id = UUID()
    private(set) var kind: PaneKind
    let web: WKWebView
    weak var host: PaneHost?

    @Published var progress: Double = 0
    @Published var loading = false
    @Published var failed = false
    @Published var loadedOnce = false
    /// The colour at the top of the page, when it is dark enough for the white clock.
    @Published var topColor: UIColor?
    var started = false
    var online: Bool { host?.online ?? true }
    var tool: Tool? { kind.tool }

    private var observers: [NSKeyValueObservation] = []
    private var downloads: [ObjectIdentifier: URL] = [:]
    private var lastURL: URL?
    private var refresher: UIRefreshControl?
    private var lockInfo: (status: String, on: Bool) = ("unavailable", false)

    static var version: String { (Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String) ?? "1.0.0" }
    /// Where downloads go: the app's own folder, shown in the Files app as "Trivedi".
    static var downloadFolder: URL { FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0] }

    init(kind: PaneKind, host: PaneHost?, configuration: WKWebViewConfiguration? = nil) {
        self.kind = kind
        self.host = host
        let popup = configuration != nil
        let cfg = configuration ?? WKWebViewConfiguration()
        if !popup {
            cfg.websiteDataStore = .default()          // shared by every page, so one sign-in covers all three
            cfg.allowsInlineMediaPlayback = true
            cfg.mediaTypesRequiringUserActionForPlayback = []
            var ua = "Mobile/15E148 TrivediApp/\(Self.version)"
            if kind == .pdf { ua += " PdfStudioIOS/\(Self.version)" }   // PdfStudio's phone layout
            cfg.applicationNameForUserAgent = ua
        }
        web = WKWebView(frame: CGRect(x: 0, y: 0, width: 390, height: 700), configuration: cfg)
        super.init()
        if !popup { cfg.userContentController.add(WeakHandler(self), name: "trivedi") }
        web.navigationDelegate = self
        web.uiDelegate = self
        // Inside a tool a swipe from the left edge asks the page first (see swipedBack); My account keeps the web view's own swipe.
        web.allowsBackForwardNavigationGestures = !popup && kind == .page
        if !popup && kind != .page {
            // a plain drag that starts at the page's left edge: a screen-edge one never fires beside the iPad's rail,
            // and the web view's own gestures would take it on a phone
            let edge = UIPanGestureRecognizer(target: self, action: #selector(swipedBack(_:)))
            edge.delegate = self
            web.addGestureRecognizer(edge)
        }
        web.allowsLinkPreview = false
        web.isOpaque = false                            // no white flash while a page loads
        web.backgroundColor = Theme.nightUI
        web.scrollView.backgroundColor = Theme.nightUI
        web.underPageBackgroundColor = Theme.nightUI
        if popup {                                      // a page the AI wrote may set no colours: black words need white paper
            web.isOpaque = true
            web.backgroundColor = .white
            web.scrollView.backgroundColor = .white
            web.underPageBackgroundColor = .white
        }
        #if DEBUG
        web.isInspectable = true
        #endif
        if !popup { installScripts() }
        if kind == .page { setPull(true) }
        observers = [
            web.observe(\.estimatedProgress) { [weak self] w, _ in
                let p = w.estimatedProgress
                Task { @MainActor in self?.progress = p; if p >= 0.9 { self?.loadedOnce = true } }
            },
            web.observe(\.isLoading) { [weak self] w, _ in
                let l = w.isLoading
                Task { @MainActor in self?.loading = l }
            },
        ]
    }

    /// The sign-in page's web view becomes Ledger Desk's, so the books it just unlocked stay unlocked.
    func becomeLedger() {
        kind = .ledger
        started = false
        installScripts()
    }

    func setLock(status: String, on: Bool) {
        lockInfo = (status, on)
        if kind == .pdf {
            installScripts()
            web.evaluateJavaScript("window.__trivediLock&&Object.assign(window.__trivediLock,{status:'\(status)',on:\(on)})", completionHandler: nil)
        }
    }

    private func installScripts() {
        let ucc = web.configuration.userContentController
        ucc.removeAllUserScripts()
        guard let u = Bundle.main.url(forResource: "shim", withExtension: "js"), let shim = try? String(contentsOf: u, encoding: .utf8) else { return }
        let tool = kind.tool?.rawValue ?? "page"
        #if DEBUG
        let test = Logic.base == Logic.production ? "" : "window.__trivediHost='\(Logic.host)';"   // test builds only
        #else
        let test = ""
        #endif
        let setup = test + "window.trivediApp={platform:'ios',version:'\(Self.version)'};" + "window.__trivediTool='\(tool)';window.__trivediVersion='\(Self.version)';window.__trivediLock={status:'\(lockInfo.status)',on:\(lockInfo.on)};"
        ucc.addUserScript(WKUserScript(source: setup + "\n" + shim, injectionTime: .atDocumentStart, forMainFrameOnly: true))
    }

    func load(_ url: URL) {
        started = true
        failed = false
        lastURL = url
        web.load(URLRequest(url: Logic.inApp(url)))
    }

    func tryAgain() {
        failed = false
        if let u = web.url, u.scheme == "https" { web.reload() }
        else if let u = lastURL { load(u) }
        else if let t = tool { load(t.url) }
    }

    /// Calls something on the page, only on our own website.
    func call(_ js: String) {
        guard Logic.isOurHost(web.url?.host) else { return }
        web.evaluateJavaScript(js, completionHandler: nil)
    }

    /// The document a preview window is showing (a PDF or a picture made in the page), for its Share button.
    /// nil for a web page.
    func document(done: @escaping (URL?) -> Void) {
        let js = """
        const r = await fetch(location.href); const b = await r.blob();
        if (b.type.indexOf('text/html') === 0) return null;
        return await new Promise(ok => { const f = new FileReader(); f.onloadend = () => ok([b.type, String(f.result).split(',')[1] || '']); f.readAsDataURL(b); });
        """
        let address = web.url?.absoluteString
        web.callAsyncJavaScript(js, arguments: [:], in: nil, in: .page) { result in
            guard case .success(let v) = result, let pair = v as? [String], pair.count == 2,
                  let data = Data(base64Encoded: pair[1]) else { done(nil); return }
            done(FileActions.tempFile(name: Logic.fileName(nil, url: address, mime: pair[0]), data: data))
        }
    }

    private func setPull(_ on: Bool) {
        if on {
            if refresher == nil {
                let r = UIRefreshControl()
                r.tintColor = Theme.amberUI
                r.addTarget(self, action: #selector(pulled), for: .valueChanged)
                refresher = r
            }
            if web.scrollView.refreshControl == nil { web.scrollView.refreshControl = refresher }
        } else if refresher?.isRefreshing != true {
            web.scrollView.refreshControl = nil
        }
    }

    @objc private func pulled() { web.reload() }

    @objc private func swipedBack(_ g: UIPanGestureRecognizer) {
        if g.state == .ended && g.translation(in: web).x > 60 { goBack() }
    }

    static let backEdge: CGFloat = 30

    /// A sideways drag to the right that began at the left edge.
    static func isBackSwipe(startX: CGFloat, velocity: CGPoint) -> Bool { startX <= backEdge && velocity.x > abs(velocity.y) }

    func gestureRecognizerShouldBegin(_ g: UIGestureRecognizer) -> Bool {
        guard let pan = g as? UIPanGestureRecognizer else { return true }
        return Self.isBackSwipe(startX: pan.location(in: web).x - pan.translation(in: web).x, velocity: pan.velocity(in: web))
    }

    func gestureRecognizer(_ g: UIGestureRecognizer, shouldRecognizeSimultaneouslyWith other: UIGestureRecognizer) -> Bool { true }

    /// The page closes what is open on top (window.__trivediBack); with nothing to close, its own history goes back.
    func goBack() {
        guard Logic.isOurHost(web.url?.host) else { if web.canGoBack { web.goBack() } else { host?.paneNothingBack(self) }; return }
        web.evaluateJavaScript("!!(window.__trivediBack&&window.__trivediBack())") { [weak self] done, _ in
            Task { @MainActor in
                guard let self = self, (done as? Bool) != true else { return }
                if self.web.canGoBack { self.web.goBack() } else { self.host?.paneNothingBack(self) }
            }
        }
    }

    // MARK: - messages from our helper script

    func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage) {
        // only our own website's top page, and only this pane's own view (not a preview window)
        guard m.webView === web, m.frameInfo.isMainFrame, m.frameInfo.securityOrigin.protocol == "https",
              Logic.isOurHost(m.frameInfo.securityOrigin.host), let d = m.body as? [String: Any], let t = d["t"] as? String else { return }
        if t == "top" { topColor = Self.darkColor(d["color"] as? String ?? ""); return }
        if t == "pull" { if kind == .ledger { setPull((d["ok"] as? Bool) ?? false) }; return }
        host?.pane(self, message: d)
    }

    /// "rgb(18, 23, 21)" from the page, only if white text reads on it.
    static func darkColor(_ css: String) -> UIColor? {
        let n = css.split(whereSeparator: { !"0123456789.".contains($0) }).compactMap { Double($0) }
        guard n.count >= 3, n.count < 4 || n[3] > 0.9, 0.2126 * n[0] + 0.7152 * n[1] + 0.0722 * n[2] < 110 else { return nil }
        return UIColor(red: n[0] / 255, green: n[1] / 255, blue: n[2] / 255, alpha: 1)
    }

    // MARK: - navigation

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = action.request.url else { decisionHandler(.allow); return }
        let scheme = url.scheme?.lowercased() ?? ""
        let main = action.targetFrame?.isMainFrame ?? true
        if action.shouldPerformDownload {
            if scheme == "blob" || scheme == "data" || Logic.isOurHost(url.host) { decisionHandler(.download) }
            else { _ = host?.pane(self, follow: url, type: action.navigationType); decisionHandler(.cancel) }
            return
        }
        // previews inside a page load inside their own frame
        if !main { decisionHandler(["http", "https", "about", "blob", "data"].contains(scheme) ? .allow : .cancel); return }
        if host?.pane(self, follow: url, type: action.navigationType) == true { decisionHandler(.cancel); return }
        decisionHandler(.allow)
    }

    func webView(_ webView: WKWebView, decidePolicyFor response: WKNavigationResponse, decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
        if response.isForMainFrame, let http = response.response as? HTTPURLResponse {
            if http.statusCode >= 500 { failed = true; decisionHandler(.cancel); return }
            if (http.value(forHTTPHeaderField: "Content-Disposition") ?? "").lowercased().hasPrefix("attachment") { decisionHandler(.download); return }
        }
        decisionHandler(response.canShowMIMEType ? .allow : .download)
    }

    func webView(_ webView: WKWebView, didStartProvisionalNavigation navigation: WKNavigation!) { failed = false }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        loadedOnce = true
        refresher?.endRefreshing()
        if let u = web.url, u.scheme == "https" { lastURL = u }
        host?.paneFinished(self)
    }

    private func loadFailed(_ error: Error) {
        refresher?.endRefreshing()
        let e = error as NSError
        if e.domain == NSURLErrorDomain && e.code == NSURLErrorCancelled { return }
        if e.domain == "WebKitErrorDomain" && (e.code == 101 || e.code == 102) { return }   // became a download, or handed to another app
        if let u = e.userInfo[NSURLErrorFailingURLErrorKey] as? URL { lastURL = u }
        failed = true
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) { loadFailed(error) }
    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) { loadFailed(error) }
    /// iOS closed the page to free memory: load it again instead of showing an empty screen.
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { if let u = lastURL { load(u) } }

    // MARK: - windows a page opens, permissions, alert / confirm / prompt

    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        host?.pane(self, newWindow: configuration, for: action)
    }

    func webViewDidClose(_ webView: WKWebView) { host?.paneClosed(self) }

    /// Camera and microphone only for our own website; iOS then asks the person with the words in Info.plist.
    func webView(_ webView: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin, initiatedByFrame frame: WKFrameInfo, type: WKMediaCaptureType, decisionHandler: @escaping (WKPermissionDecision) -> Void) {
        decisionHandler(origin.protocol == "https" && Logic.isOurHost(origin.host) ? .grant : .deny)
    }

    private func ask(_ message: String, field: String?, cancel: Bool, done: @escaping (Bool, String?) -> Void) {
        guard let top = Presenter.top else { done(false, nil); return }
        let a = UIAlertController(title: tool?.title ?? "Trivedi", message: message, preferredStyle: .alert)
        if let f = field { a.addTextField { $0.text = f } }
        if cancel { a.addAction(UIAlertAction(title: "Cancel", style: .cancel) { _ in done(false, nil) }) }
        a.addAction(UIAlertAction(title: "OK", style: .default) { [weak a] _ in done(true, a?.textFields?.first?.text ?? "") })
        top.present(a, animated: true)
    }

    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
        ask(message, field: nil, cancel: false) { _, _ in completionHandler() }
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        ask(message, field: nil, cancel: true) { ok, _ in completionHandler(ok) }
    }

    func webView(_ webView: WKWebView, runJavaScriptTextInputPanelWithPrompt prompt: String, defaultText: String?, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (String?) -> Void) {
        ask(prompt, field: defaultText ?? "", cancel: true) { ok, text in completionHandler(ok ? text : nil) }
    }

    // MARK: - downloads (links, blob: and data: files made inside the page)

    func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) { download.delegate = self }
    func webView(_ webView: WKWebView, navigationResponse: WKNavigationResponse, didBecome download: WKDownload) { download.delegate = self }

    func download(_ download: WKDownload, decideDestinationUsing response: URLResponse, suggestedFilename: String, completionHandler: @escaping (URL?) -> Void) {
        let folder = Self.downloadFolder
        let name = Logic.freeName(Logic.fileName(suggestedFilename, url: response.url?.absoluteString, mime: response.mimeType)) {
            FileManager.default.fileExists(atPath: folder.appendingPathComponent($0).path)
        }
        let dest = folder.appendingPathComponent(name)
        downloads[ObjectIdentifier(download)] = dest
        completionHandler(dest)
    }

    func downloadDidFinish(_ download: WKDownload) {
        if let dest = downloads.removeValue(forKey: ObjectIdentifier(download)) { host?.pane(self, saved: dest) }
    }

    func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) {
        if let dest = downloads.removeValue(forKey: ObjectIdentifier(download)) { try? FileManager.default.removeItem(at: dest) }
        host?.paneDownloadFailed(self)
    }
}

/// The screen on top, for sheets and alerts that UIKit has to present.
@MainActor
enum Presenter {
    static var window: UIWindow? {
        UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.flatMap(\.windows).first { $0.isKeyWindow }
            ?? UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.flatMap(\.windows).first
    }
    static var top: UIViewController? {
        var v = window?.rootViewController
        while let p = v?.presentedViewController, !p.isBeingDismissed { v = p }
        return v
    }
}
