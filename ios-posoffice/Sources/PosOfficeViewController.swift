import UIKit
import WebKit

/// Store POS Back Office: https://trivedipos.com/pos/ in a web view (the iPhone twin of android-posoffice).
///
/// The website already knows the Android app by `window.PosAndroid`, so this app offers the same object name with the calls
/// that make sense on an iPhone (getVersion, setAtTop). It has no `getPushToken`: this app has no notifications.
final class PosOfficeViewController: WebHostViewController, UIGestureRecognizerDelegate {
    private var loadingObservation: NSKeyValueObservation?
    private var atTop = true                 // the page says when its list is scrolled to the top
    private var pullArmed = false
    private var refreshing = false
    private let spinner = UIActivityIndicatorView(style: .large)

    init() {
        super.init(config: HostConfig(
            appName: "Back Office",
            startURL: URL(string: "https://trivedipos.com/pos/")!,
            host: "trivedipos.com",
            pathPrefix: "/pos",
            bridgeName: "PosAndroid",
            handlerName: "posBridge",
            uaName: "StorePosOfficeIOS",
            background: UIColor(red: 0.043, green: 0.078, blue: 0.141, alpha: 1),
            lockAfter: 120,
            keychainService: "com.trivedipos.posoffice.session",
            cookieName: "ld_s",              // the Trivedi account sign-in (never the password)
            cookiePath: "/",
            cookieMaxAge: 30 * 86400,
            cookieSameSite: .sameSiteStrict))
    }

    required init?(coder: NSCoder) { fatalError("not used") }

    override func viewDidLoad() {
        super.viewDidLoad()
        // The left-edge swipe asks the page first (like the Android Back button), so the built-in web gesture is off.
        webView.allowsBackForwardNavigationGestures = false
        let edge = UIScreenEdgePanGestureRecognizer(target: self, action: #selector(edgeSwiped(_:)))
        edge.edges = .left
        edge.delegate = self
        webView.addGestureRecognizer(edge)

        let pull = UIPanGestureRecognizer(target: self, action: #selector(pulled(_:)))
        pull.delegate = self
        pull.cancelsTouchesInView = false
        webView.addGestureRecognizer(pull)

        spinner.color = UIColor(red: 0.486, green: 0.753, blue: 1, alpha: 1)
        spinner.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(spinner)
        NSLayoutConstraint.activate([
            spinner.centerXAnchor.constraint(equalTo: view.centerXAnchor),
            spinner.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor, constant: 48),
        ])

        loadingObservation = webView.observe(\.isLoading) { [weak self] _, _ in
            DispatchQueue.main.async { self?.loadingChanged() }
        }
        let nc = NotificationCenter.default
        nc.addObserver(self, selector: #selector(leaving), name: UIApplication.didEnterBackgroundNotification, object: nil)
        nc.addObserver(self, selector: #selector(returning), name: UIApplication.willEnterForegroundNotification, object: nil)
    }

    // MARK: - JavaScript

    override func bridgeObjectJS() -> String {
        """
        {
          getVersion:function(){return String(st.version||'');},
          setAtTop:function(top){post('setAtTop',!!top);}
        }
        """
    }

    override func refreshUserScript() {
        super.refreshUserScript()   // removes all scripts and adds the bridge again
        webView.configuration.userContentController.addUserScript(
            WKUserScript(source: Self.appScript, injectionTime: .atDocumentStart, forMainFrameOnly: true))
    }

    /// What the iPhone app changes on the website's pages (only inside this app):
    /// - window.print() does nothing in an iPhone web view, so "Print / PDF" asks the app;
    /// - the Notifications tile is hidden (this app has none);
    /// - links and lines about other platforms are hidden (App Store rule), and the plain web pages get a way back.
    private static let appScript = """
    (function(){try{
    var l=location;
    if(l.protocol!=='https:'||l.hostname!=='trivedipos.com')return;
    var p=l.pathname;
    if(p==='/pos'||p.indexOf('/pos/')===0){
      window.print=function(){try{window.webkit.messageHandlers.posBridge.postMessage({m:'print'});}catch(e){}};
    }
    document.addEventListener('DOMContentLoaded',function(){
      var info=p==='/posoffice-privacy'||p==='/delete-account'||p==='/trivedi-privacy';
      var css='[data-a="phMore"][data-v="phnotif"]{display:none!important}a[href="/download"],a[href$="/android"]{display:none!important}';
      if(info)css+='header.top,footer.foot{display:none!important}';
      var s=document.createElement('style');s.textContent=css;document.head.appendChild(s);
      if(!info)return;
      document.querySelectorAll('li').forEach(function(li){if(/Android/.test(li.textContent))li.style.display='none';});
      var a=document.createElement('a');a.href='/pos/';a.textContent='\\u2039 Back Office';
      a.style.cssText='position:fixed;left:12px;bottom:12px;z-index:2147483000;background:#1f5fbf;color:#fff;font:bold 15px -apple-system,sans-serif;padding:12px 18px;border-radius:999px;text-decoration:none';
      document.body.appendChild(a);
    });
    }catch(e){}})();
    """

    override func handleBridge(_ method: String, _ arg: Any?) {
        switch method {
        case "setAtTop": atTop = (arg as? Bool) ?? true
        case "print": printPage()
        default: super.handleBridge(method, arg)
        }
    }

    /// The report is already in the page's print area. AirPrint, or save as a PDF from the print screen's share button.
    private func printPage() {
        let pc = UIPrintInteractionController.shared
        let info = UIPrintInfo(dictionary: nil)
        info.outputType = .general
        info.jobName = "Store POS report"
        pc.printInfo = info
        pc.printFormatter = webView.viewPrintFormatter()
        pc.present(animated: true, completionHandler: nil)
    }

    // MARK: - which pages open inside

    /// The Back Office, signing in, and the two pages its More screen links to. The rest of the website opens in Safari.
    private static func staysInside(_ path: String) -> Bool {
        let pages = ["/pos", "/signin", "/signup", "/books/login", "/posoffice-privacy", "/delete-account", "/trivedi-privacy"]
        return pages.contains { path == $0 || path.hasPrefix($0 + "/") }
    }

    override func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        if let url = navigationAction.request.url, !navigationAction.shouldPerformDownload,
           navigationAction.targetFrame?.isMainFrame ?? true,
           url.scheme?.lowercased() == "https", isOurHost(url.host), !Self.staysInside(url.path) {
            decisionHandler(.cancel)
            // "Sign out" goes to the website's home page: show the Back Office sign-in instead.
            if url.path.isEmpty || url.path == "/" { loadStart() } else { UIApplication.shared.open(url) }
            return
        }
        super.webView(webView, decidePolicyFor: navigationAction, decisionHandler: decisionHandler)
    }

    // MARK: - kept sign-in

    private func loadingChanged() {
        if webView.isLoading { atTop = true; return }
        guard let url = webView.url, url.scheme == "https", isOurHost(url.host) else { return }
        let signingIn = ["/signin", "/signup", "/books/login"].contains { url.path.hasPrefix($0) }
        Task { @MainActor in
            if await self.currentSessionCookie() != nil { self.captureSessionFromCookie() }
            else if !signingIn { self.forgetSession() }     // signed out: do not put the old sign-in back
        }
    }

    @objc private func leaving() {
        Task { @MainActor in
            if await self.currentSessionCookie() != nil { self.captureSessionFromCookie() }
        }
    }

    @objc private func returning() {
        if webView.url?.isFileURL == true { loadStart() }   // was on the offline page: try again
    }

    // MARK: - swipe back and pull to refresh

    func gestureRecognizer(_ gestureRecognizer: UIGestureRecognizer, shouldRecognizeSimultaneouslyWith other: UIGestureRecognizer) -> Bool { true }

    @objc private func edgeSwiped(_ g: UIScreenEdgePanGestureRecognizer) {
        guard g.state == .ended, g.translation(in: view).x > 60 else { return }
        if isBridgePage(webView.url) {
            // Same hook as the Android Back button: closes a window or goes back to Today.
            callPage("window.posAndroidBack&&window.posAndroidBack()")
        } else if webView.canGoBack {
            webView.goBack()
        } else {
            loadStart()
        }
    }

    @objc private func pulled(_ g: UIPanGestureRecognizer) {
        let t = g.translation(in: view)
        switch g.state {
        case .began:
            pullArmed = !refreshing && atTop && webView.scrollView.contentOffset.y <= 0 && g.location(in: view).x > 30
        case .ended:
            if pullArmed && atTop && t.y > 130 && t.y > abs(t.x) * 2 { doRefresh() }
            pullArmed = false
        default:
            break
        }
    }

    /// The page re-reads the store data (window.boRefresh). If it is not there (sign-in, offline page) the page is reloaded.
    private func doRefresh() {
        refreshing = true
        spinner.startAnimating()
        let done: (Double) -> Void = { [weak self] wait in
            DispatchQueue.main.asyncAfter(deadline: .now() + wait) {
                self?.spinner.stopAnimating()
                self?.refreshing = false
            }
        }
        if webView.url?.isFileURL == true { loadStart(); done(2); return }
        webView.evaluateJavaScript("(function(){try{return window.boRefresh?(window.boRefresh(),true):false}catch(e){return false}})()") { [weak self] value, _ in
            if (value as? Bool) == true { done(0.9) } else { self?.webView.reload(); done(2) }
        }
    }
}
