import UIKit
import WebKit

/// Settings that make the two apps different (Hotel Desk and PdfStudio share everything else).
struct HostConfig {
    let appName: String             // "Hotel Desk"
    let startURL: URL               // https://trivedipos.com/hotel/
    let host: String                // trivedipos.com (only this host may use the JavaScript bridge)
    let pathPrefix: String          // /hotel (only pages under it may use the bridge)
    let bridgeName: String          // HotelIOS / PdfIOS
    let handlerName: String         // name of the WebKit message handler
    let uaName: String              // HotelDeskIOS / PdfStudioIOS
    let background: UIColor
    let lockAfter: TimeInterval     // seconds in the background before the app locks again
    let keychainService: String
    let cookieName: String          // hd_s / pdfs_session
    let cookiePath: String
    let cookieMaxAge: TimeInterval
    let cookieSameSite: HTTPCookieStringPolicy
    /// More sign-in cookies kept the same way (Hotel Desk keeps the Trivedi account cookie ld_s too, so Ledger Desk / PdfStudio opened
    /// from the Apps button do not ask to sign in again).
    var alsoKeep: [KeptCookie] = []
}

/// A sign-in cookie (HttpOnly, 64 hex characters) that the app keeps in the Keychain and puts back if the web view loses it.
struct KeptCookie {
    let name: String
    let path: String
    let maxAge: TimeInterval
}

/// WebKit keeps a strong reference to its message handler; this stops that from keeping the screen alive forever.
private final class WeakScriptHandler: NSObject, WKScriptMessageHandler {
    weak var target: WKScriptMessageHandler?
    init(_ target: WKScriptMessageHandler) { self.target = target }
    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        target?.userContentController(userContentController, didReceive: message)
    }
}

/// One full-screen web view for https://trivedipos.com/..., with the offline page, the app lock, the kept sign-in,
/// external links, downloads, JavaScript dialogs and camera permission. Subclasses add the JavaScript bridge calls.
class WebHostViewController: UIViewController, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler, WKDownloadDelegate {
    let hostConfig: HostConfig
    private(set) var webView: WKWebView!
    private var cover: LockCoverView?
    private var locked = false
    private var authBusy = false
    private var backgroundedAt: Date?
    private var downloadTargets: [ObjectIdentifier: URL] = [:]
    private let lockKey = "applock"

    init(config: HostConfig) {
        self.hostConfig = config
        super.init(nibName: nil, bundle: nil)
    }

    required init?(coder: NSCoder) { fatalError("not used") }

    var appVersion: String { (Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String) ?? "1.0" }

    // MARK: - what subclasses provide

    /// The JavaScript object literal for window.<bridgeName>. It may use `st` (the cached state) and `post(name, arg)`.
    func bridgeObjectJS() -> String { "{}" }
    /// More values for the cached state (getters that must look synchronous to the page).
    func extraState() -> [String: Any] { [:] }
    /// A call from the page (already checked: main frame, https, our host, under the path prefix).
    func handleBridge(_ method: String, _ arg: Any?) {
        switch method {
        case "setAppLock":
            lockPref = (arg as? Bool) ?? false
            if !lockPref { locked = false; hideCover() }
            refreshState()
        default: break
        }
    }

    // MARK: - setup

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = hostConfig.background

        let cfg = WKWebViewConfiguration()
        cfg.websiteDataStore = .default()
        cfg.allowsInlineMediaPlayback = true
        cfg.applicationNameForUserAgent = "\(hostConfig.uaName)/\(appVersion)"
        cfg.userContentController.add(WeakScriptHandler(self), name: hostConfig.handlerName)
        let wv = WKWebView(frame: .zero, configuration: cfg)
        wv.navigationDelegate = self
        wv.uiDelegate = self
        wv.allowsBackForwardNavigationGestures = true
        wv.isOpaque = false
        wv.backgroundColor = hostConfig.background
        wv.scrollView.backgroundColor = hostConfig.background
        #if DEBUG
        if #available(iOS 16.4, *) { wv.isInspectable = true }
        #endif
        wv.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(wv)
        let g = view.safeAreaLayoutGuide
        NSLayoutConstraint.activate([
            wv.topAnchor.constraint(equalTo: g.topAnchor),
            wv.bottomAnchor.constraint(equalTo: g.bottomAnchor),
            wv.leadingAnchor.constraint(equalTo: g.leadingAnchor),
            wv.trailingAnchor.constraint(equalTo: g.trailingAnchor),
        ])
        webView = wv
        refreshUserScript()

        let nc = NotificationCenter.default
        nc.addObserver(self, selector: #selector(appWillResignActive), name: UIApplication.willResignActiveNotification, object: nil)
        nc.addObserver(self, selector: #selector(appDidEnterBackground), name: UIApplication.didEnterBackgroundNotification, object: nil)
        nc.addObserver(self, selector: #selector(appWillEnterForeground), name: UIApplication.willEnterForegroundNotification, object: nil)
        nc.addObserver(self, selector: #selector(appDidBecomeActive), name: UIApplication.didBecomeActiveNotification, object: nil)

        if lockActive { locked = true; showCover(locked: true) }
        Task { @MainActor in
            await self.restoreSessionCookie()
            self.loadStart()
        }
    }

    func loadStart() { webView.load(URLRequest(url: hostConfig.startURL)) }

    func showOffline() {
        guard let u = Bundle.main.url(forResource: "offline", withExtension: "html") else { return }
        webView.loadFileURL(u, allowingReadAccessTo: u.deletingLastPathComponent())
    }

    // MARK: - trusted pages

    func isOurHost(_ host: String?) -> Bool {
        guard let h = host?.lowercased() else { return false }
        return h == hostConfig.host || h.hasSuffix("." + hostConfig.host)
    }

    /// Only https://trivedipos.com/<prefix>... may use the bridge.
    func isBridgePage(_ url: URL?) -> Bool {
        guard let u = url, u.scheme?.lowercased() == "https", u.host?.lowercased() == hostConfig.host else { return false }
        let p = u.path
        return p == hostConfig.pathPrefix || p.hasPrefix(hostConfig.pathPrefix + "/")
    }

    // MARK: - JavaScript bridge

    static func jsonString(_ obj: Any) -> String {
        guard let d = try? JSONSerialization.data(withJSONObject: obj, options: [.fragmentsAllowed]),
              let s = String(data: d, encoding: .utf8) else { return "null" }
        return s
    }

    func baseState() -> [String: Any] {
        var s: [String: Any] = ["version": appVersion, "bio": AppAuth.status(), "lock": lockActive]
        for (k, v) in extraState() { s[k] = v }
        return s
    }

    private func buildScript() -> String {
        let h = hostConfig
        return """
        (function(){try{
        var l=location;
        if(l.protocol!=='https:'||l.hostname!=='\(h.host)'||!(l.pathname==='\(h.pathPrefix)'||l.pathname.indexOf('\(h.pathPrefix)/')===0))return;
        var st=\(Self.jsonString(baseState()));
        var post=function(m,a){try{window.webkit.messageHandlers.\(h.handlerName).postMessage({m:m,a:(a===undefined?null:a)});}catch(e){}};
        window.__iosSet=function(s){for(var k in s){st[k]=s[k];}};
        window.\(h.bridgeName)=\(bridgeObjectJS());
        }catch(e){}})();
        """
    }

    /// Re-makes the start-of-page script (so the next page sees fresh values) and tells the page that is open now.
    func refreshUserScript() {
        let ucc = webView.configuration.userContentController
        ucc.removeAllUserScripts()
        ucc.addUserScript(WKUserScript(source: buildScript(), injectionTime: .atDocumentStart, forMainFrameOnly: true))
    }

    func refreshState() {
        refreshUserScript()
        if isBridgePage(webView.url) {
            let small: [String: Any] = ["bio": AppAuth.status(), "lock": lockActive]
            webView.evaluateJavaScript("window.__iosSet&&window.__iosSet(\(Self.jsonString(small)))", completionHandler: nil)
        }
    }

    /// Runs a JavaScript call on the page, only if it is one of our own pages.
    func callPage(_ js: String) {
        guard isBridgePage(webView.url) else { return }
        webView.evaluateJavaScript(js, completionHandler: nil)
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame, isBridgePage(message.frameInfo.request.url), isBridgePage(webView.url) else { return }
        guard let d = message.body as? [String: Any], let m = d["m"] as? String else { return }
        let a = d["a"]
        handleBridge(m, a is NSNull ? nil : a)
    }

    // MARK: - kept sign-in (cookie in the Keychain; never the password)

    var sessionPattern: String { "^[a-f0-9]{64}$" }
    func isValidSession(_ s: String?) -> Bool { s != nil && s!.range(of: sessionPattern, options: .regularExpression) != nil }
    var savedSession: String? { Keychain.get(service: hostConfig.keychainService, account: hostConfig.cookieName) }
    func saveSessionValue(_ v: String) { if isValidSession(v) { Keychain.set(v, service: hostConfig.keychainService, account: hostConfig.cookieName) } }
    func forgetSession() {
        Keychain.delete(service: hostConfig.keychainService, account: hostConfig.cookieName)
        for k in hostConfig.alsoKeep { Keychain.delete(service: hostConfig.keychainService, account: k.name) }
    }

    /// The value of one of our cookies the web view holds right now (they are HttpOnly, so only the app can read them, not the page).
    func cookieValue(_ name: String) async -> String? {
        let cookies = await webView.configuration.websiteDataStore.httpCookieStore.allCookies()
        return cookies.first { $0.name == name && $0.domain.lowercased().hasSuffix(hostConfig.host) }?.value
    }

    /// The sign-in cookie the web view holds right now.
    func currentSessionCookie() async -> String? { await cookieValue(hostConfig.cookieName) }

    func captureSessionFromCookie() {
        Task { @MainActor in
            if let v = await self.currentSessionCookie() { self.saveSessionValue(v) }
            for k in self.hostConfig.alsoKeep {
                if let v = await self.cookieValue(k.name), self.isValidSession(v) { Keychain.set(v, service: self.hostConfig.keychainService, account: k.name) }
            }
        }
    }

    private func putCookie(name: String, value: String, path: String, maxAge: TimeInterval) async {
        let props: [HTTPCookiePropertyKey: Any] = [
            .name: name,
            .value: value,
            .domain: hostConfig.host,
            .path: path,
            .secure: "TRUE",
            .expires: Date().addingTimeInterval(maxAge),
            HTTPCookiePropertyKey("HttpOnly"): "TRUE",
            .sameSitePolicy: hostConfig.cookieSameSite,
        ]
        if let c = HTTPCookie(properties: props) {
            await webView.configuration.websiteDataStore.httpCookieStore.setCookie(c)
        }
    }

    /// Puts the saved sign-ins back into the web view if the web view lost its cookies.
    func restoreSessionCookie() async {
        if let t = savedSession, isValidSession(t), await currentSessionCookie() == nil {
            await putCookie(name: hostConfig.cookieName, value: t, path: hostConfig.cookiePath, maxAge: hostConfig.cookieMaxAge)
        }
        for k in hostConfig.alsoKeep {
            if let t = Keychain.get(service: hostConfig.keychainService, account: k.name), isValidSession(t), await cookieValue(k.name) == nil {
                await putCookie(name: k.name, value: t, path: k.path, maxAge: k.maxAge)
            }
        }
    }

    // MARK: - app lock

    var lockPref: Bool {
        get { UserDefaults.standard.bool(forKey: lockKey) }
        set { UserDefaults.standard.set(newValue, forKey: lockKey) }
    }
    /// The lock is on AND this iPhone can still do it (if the passcode was removed we never lock the person out).
    var lockActive: Bool { lockPref && AppAuth.status() == "ok" }

    private func showCover(locked isLocked: Bool) {
        if cover == nil {
            let c = LockCoverView(appName: hostConfig.appName)
            c.onUnlock = { [weak self] in self?.promptUnlock() }
            c.translatesAutoresizingMaskIntoConstraints = false
            view.addSubview(c)
            NSLayoutConstraint.activate([
                c.topAnchor.constraint(equalTo: view.topAnchor), c.bottomAnchor.constraint(equalTo: view.bottomAnchor),
                c.leadingAnchor.constraint(equalTo: view.leadingAnchor), c.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            ])
            cover = c
        }
        cover?.setLocked(isLocked)
        if let c = cover { view.bringSubviewToFront(c) }
    }

    private func hideCover() {
        cover?.removeFromSuperview()
        cover = nil
    }

    private func promptUnlock() {
        guard !authBusy else { return }
        authBusy = true
        AppAuth.authenticate(reason: "Unlock \(hostConfig.appName)") { [weak self] ok in
            guard let self = self else { return }
            self.authBusy = false
            if ok { self.locked = false; self.hideCover() } else { self.showCover(locked: true) }
        }
    }

    @objc private func appWillResignActive() {
        // Hide the page in the app-switcher picture when the lock is on.
        if lockActive && !authBusy && cover == nil { showCover(locked: locked) }
    }

    @objc private func appDidEnterBackground() { backgroundedAt = Date() }

    @objc private func appWillEnterForeground() {
        if lockActive, let t = backgroundedAt, Date().timeIntervalSince(t) > hostConfig.lockAfter { locked = true }
        backgroundedAt = nil
    }

    @objc private func appDidBecomeActive() {
        refreshState()
        if lockActive && locked {
            showCover(locked: true)
            promptUnlock()
        } else if !authBusy {
            hideCover()
        }
    }

    // MARK: - navigation: only our website opens inside; everything else goes to Safari / the right app

    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = navigationAction.request.url else { decisionHandler(.allow); return }
        if navigationAction.shouldPerformDownload { decisionHandler(.download); return }
        let scheme = url.scheme?.lowercased() ?? ""
        let isMain = navigationAction.targetFrame?.isMainFrame ?? true
        if scheme == "about" || scheme == "blob" || scheme == "data" { decisionHandler(.allow); return }
        if scheme == "file" { decisionHandler(url.lastPathComponent == "offline.html" ? .allow : .cancel); return }
        if scheme == "http" || scheme == "https" {
            if !isMain || isOurHost(url.host) { decisionHandler(.allow); return }
            UIApplication.shared.open(url)
            decisionHandler(.cancel)
            return
        }
        // tel:, mailto:, maps ... go to the app that handles them
        if isMain { UIApplication.shared.open(url) }
        decisionHandler(.cancel)
    }

    func webView(_ webView: WKWebView, decidePolicyFor navigationResponse: WKNavigationResponse, decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
        if navigationResponse.isForMainFrame, let http = navigationResponse.response as? HTTPURLResponse {
            if http.statusCode >= 500 { showOffline(); decisionHandler(.cancel); return }
            let disp = (http.value(forHTTPHeaderField: "Content-Disposition") ?? "").lowercased()
            if disp.hasPrefix("attachment") { decisionHandler(.download); return }
        }
        decisionHandler(navigationResponse.canShowMIMEType ? .allow : .download)
    }

    private func handleLoadFailure(_ error: Error) {
        let e = error as NSError
        if e.domain == NSURLErrorDomain && e.code == NSURLErrorCancelled { return }
        if e.domain == "WebKitErrorDomain" && (e.code == 102 || e.code == 101) { return }   // a download or a link handed to another app
        showOffline()
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) { handleLoadFailure(error) }
    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) { handleLoadFailure(error) }
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { loadStart() }

    // target=_blank and window.open
    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for navigationAction: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let url = navigationAction.request.url {
            if isOurHost(url.host) { webView.load(navigationAction.request) } else { UIApplication.shared.open(url) }
        }
        return nil
    }

    // MARK: - camera for getUserMedia (video only, our own site only)

    func webView(_ webView: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin, initiatedByFrame frame: WKFrameInfo, type: WKMediaCaptureType, decisionHandler: @escaping (WKPermissionDecision) -> Void) {
        if type == .camera && origin.protocol == "https" && isOurHost(origin.host) { decisionHandler(.grant) } else { decisionHandler(.deny) }
    }

    // MARK: - alert(), confirm(), prompt()

    func topViewController() -> UIViewController {
        var v: UIViewController = self
        while let p = v.presentedViewController { v = p }
        return v
    }

    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
        let a = UIAlertController(title: hostConfig.appName, message: message, preferredStyle: .alert)
        a.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler() })
        topViewController().present(a, animated: true)
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        let a = UIAlertController(title: hostConfig.appName, message: message, preferredStyle: .alert)
        a.addAction(UIAlertAction(title: "Cancel", style: .cancel) { _ in completionHandler(false) })
        a.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler(true) })
        topViewController().present(a, animated: true)
    }

    func webView(_ webView: WKWebView, runJavaScriptTextInputPanelWithPrompt prompt: String, defaultText: String?, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (String?) -> Void) {
        let a = UIAlertController(title: hostConfig.appName, message: prompt, preferredStyle: .alert)
        a.addTextField { $0.text = defaultText }
        a.addAction(UIAlertAction(title: "Cancel", style: .cancel) { _ in completionHandler(nil) })
        a.addAction(UIAlertAction(title: "OK", style: .default) { [weak a] _ in completionHandler(a?.textFields?.first?.text ?? "") })
        topViewController().present(a, animated: true)
    }

    // MARK: - files: downloads and sharing

    func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) { download.delegate = self }
    func webView(_ webView: WKWebView, navigationResponse: WKNavigationResponse, didBecome download: WKDownload) { download.delegate = self }

    func download(_ download: WKDownload, decideDestinationUsing response: URLResponse, suggestedFilename: String, completionHandler: @escaping (URL?) -> Void) {
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        let dest = dir.appendingPathComponent(Self.safeFileName(suggestedFilename))
        downloadTargets[ObjectIdentifier(download)] = dest
        completionHandler(dest)
    }

    func downloadDidFinish(_ download: WKDownload) {
        if let dest = downloadTargets.removeValue(forKey: ObjectIdentifier(download)) { presentShare([dest]) }
    }

    func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) {
        downloadTargets.removeValue(forKey: ObjectIdentifier(download))
        let a = UIAlertController(title: hostConfig.appName, message: "The file could not be downloaded.", preferredStyle: .alert)
        a.addAction(UIAlertAction(title: "OK", style: .default))
        topViewController().present(a, animated: true)
    }

    static func safeFileName(_ name: String) -> String {
        let last = (name as NSString).lastPathComponent
        let cleaned = last.replacingOccurrences(of: "[\\\\/:*?\"<>|\\u{0}-\\u{1F}]", with: "_", options: .regularExpression)
        return cleaned.isEmpty || cleaned == "." || cleaned == ".." ? "file" : cleaned
    }

    func presentShare(_ items: [Any]) {
        let vc = UIActivityViewController(activityItems: items, applicationActivities: nil)
        if let pop = vc.popoverPresentationController {
            pop.sourceView = view
            pop.sourceRect = CGRect(x: view.bounds.midX, y: view.bounds.midY, width: 1, height: 1)
            pop.permittedArrowDirections = []
        }
        topViewController().present(vc, animated: true)
    }

    /// Plain base64 (a data: prefix is tolerated) to bytes.
    static func decodeBase64(_ s: String) -> Data? {
        var t = s
        if t.hasPrefix("data:"), let comma = t.firstIndex(of: ",") { t = String(t[t.index(after: comma)...]) }
        return Data(base64Encoded: t, options: .ignoreUnknownCharacters)
    }
}
