import UIKit
import WebKit
import Network
import UniformTypeIdentifiers

/// Store POS for iPad.
/// The POS screens are the same web app as Windows and Android (index.html + android-shim.js), served from storepos://app/
/// inside a full-screen web view. This screen gives the page the same bridge the Android app has (window.AndroidPOS, with
/// isIOS = true): a SQLite database, receipt printing (network printers and AirPrint), backups, and online updates.
///
/// The Android bridge is synchronous (the page reads `AndroidPOS.sql(...)` straight away). iOS web views have no synchronous
/// calls, except JavaScript's prompt(): so the injected bridge calls prompt("__storepos__", json) and this class answers it
/// in `runJavaScriptTextInputPanelWithPrompt` (instantly, without showing anything). Slow work (printing, files, network)
/// goes through `AndroidPOS.call(id, method, args)` and the answer comes back with window.__posCb(id, json), as on Android.
final class POSViewController: UIViewController, WKUIDelegate, WKNavigationDelegate, WKScriptMessageHandler, WKURLSchemeHandler, UIDocumentPickerDelegate {
    static let scheme = "storepos"
    static let startURL = URL(string: "storepos://app/index.html")!

    private var web: WKWebView!
    private let db = POSDatabase()
    private let files = WebFiles()
    private var pickerReply: ((String) -> Void)?
    private var pickerIsRestore = false
    private var updateTimer: Timer?

    override var prefersStatusBarHidden: Bool { true }
    override var prefersHomeIndicatorAutoHidden: Bool { true }
    override var preferredScreenEdgesDeferringSystemGestures: UIRectEdge { .bottom }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = UIColor(red: 0.07, green: 0.11, blue: 0.18, alpha: 1)
        UIApplication.shared.isIdleTimerDisabled = true   // keep the register screen on

        let cfg = WKWebViewConfiguration()
        cfg.setURLSchemeHandler(self, forURLScheme: POSViewController.scheme)
        cfg.websiteDataStore = .default()
        cfg.allowsInlineMediaPlayback = true
        cfg.mediaTypesRequiringUserActionForPlayback = []
        let uc = WKUserContentController()
        uc.add(WeakHandler(self), name: "pos")
        uc.addUserScript(WKUserScript(source: POSViewController.bridgeJS, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        cfg.userContentController = uc

        web = WKWebView(frame: view.bounds, configuration: cfg)
        web.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        web.uiDelegate = self
        web.navigationDelegate = self
        web.scrollView.contentInsetAdjustmentBehavior = .never
        web.scrollView.bounces = false
        web.allowsBackForwardNavigationGestures = false
        web.customUserAgent = nil
        if #available(iOS 16.4, *) { web.isInspectable = true }
        view.addSubview(web)
        web.load(URLRequest(url: POSViewController.startURL))

        // check for an update a minute after start, then every 6 hours (the page shows the "update available" bar)
        DispatchQueue.main.asyncAfter(deadline: .now() + 60) { [weak self] in self?.autoCheck() }
        updateTimer = Timer.scheduledTimer(withTimeInterval: 6 * 3600, repeats: true) { [weak self] _ in self?.autoCheck() }
    }

    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        web.frame = view.bounds
    }

    private func autoCheck() {
        Task { @MainActor in
            guard let r = try? await files.checkUpdate(), let a = r["available"] as? [String: Any] else { return }
            let j = POSDatabase.json(a)
            web.evaluateJavaScript("window.__posUpd&&window.__posUpd(\(POSDatabase.json(j)))", completionHandler: nil)
        }
    }

    // MARK: - the injected bridge (same names as Android's window.AndroidPOS)
    static let bridgeJS = """
    (function () {
      if (window.AndroidPOS) return;
      function s(m, a) { var r = prompt('__storepos__', JSON.stringify({ m: m, a: a })); return r == null ? '' : r; }
      window.AndroidPOS = {
        isIOS: true,
        sql: function (q, p) { return s('sql', [q, p]); },
        exec: function (q, p) { return s('exec', [q, p]); },
        execBatch: function (j) { return s('execBatch', [j]); },
        getPref: function (k) { return s('getPref', [k]); },
        setPref: function (k, v) { s('setPref', [k, v]); },
        deviceId: function () { return s('deviceId', []); },
        shellVersion: function () { return s('shellVersion', []); },
        webVersion: function () { return s('webVersion', []); },
        bundledVersion: function () { return s('bundledVersion', []); },
        hasPrevious: function () { return s('hasPrevious', []) === 'true'; },
        exit: function () { },
        call: function (id, m, args) { window.webkit.messageHandlers.pos.postMessage({ id: id, m: m, args: args || '{}' }); }
      };
    })();
    """

    /// Synchronous calls (answered through prompt()).
    private func syncCall(_ m: String, _ a: [Any]) -> String {
        func str(_ i: Int) -> String? { i < a.count ? a[i] as? String : nil }
        switch m {
        case "sql": return db.query(str(0) ?? "", str(1))
        case "exec": return db.exec(str(0) ?? "", str(1))
        case "execBatch": return db.execBatch(str(0) ?? "[]")
        case "getPref": return UserDefaults.standard.string(forKey: "p_" + (str(0) ?? "")) ?? ""
        case "setPref": UserDefaults.standard.set(str(1) ?? "", forKey: "p_" + (str(0) ?? "")); return ""
        case "deviceId": return POSViewController.deviceId
        case "shellVersion": return (Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String) ?? "?"
        case "webVersion": return files.webVersion
        case "bundledVersion": return files.bundledVersion
        case "hasPrevious": return files.hasPrevious ? "true" : "false"
        default: return ""
        }
    }

    /// A Computer ID for licensing that stays the same for this iPad, even after the app is deleted and put back
    /// (kept in the Keychain, this device only).
    static let deviceId: String = {
        let svc = "com.storeposapp.pos", acct = "deviceId"
        if let v = Keychain.get(service: svc, account: acct), !v.isEmpty { return v }
        let v = (UIDevice.current.identifierForVendor ?? UUID()).uuidString.replacingOccurrences(of: "-", with: "").lowercased()
        Keychain.set(v, service: svc, account: acct)
        return v
    }()

    func webView(_ webView: WKWebView, runJavaScriptTextInputPanelWithPrompt prompt: String, defaultText: String?, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (String?) -> Void) {
        if prompt == "__storepos__", frame.request.url?.scheme == POSViewController.scheme {
            guard let d = defaultText?.data(using: .utf8), let o = try? JSONSerialization.jsonObject(with: d) as? [String: Any], let m = o["m"] as? String else { completionHandler(""); return }
            completionHandler(syncCall(m, (o["a"] as? [Any]) ?? []))
            return
        }
        // a normal prompt() from the page
        let ac = UIAlertController(title: nil, message: prompt, preferredStyle: .alert)
        ac.addTextField { $0.text = defaultText }
        ac.addAction(UIAlertAction(title: "Cancel", style: .cancel) { _ in completionHandler(nil) })
        ac.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler(ac.textFields?.first?.text) })
        present(ac, animated: true)
    }

    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
        let ac = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        ac.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler() })
        present(ac, animated: true)
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        let ac = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        ac.addAction(UIAlertAction(title: "Cancel", style: .cancel) { _ in completionHandler(false) })
        ac.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler(true) })
        present(ac, animated: true)
    }

    // camera for barcode / invoice photos inside the page
    @available(iOS 15.0, *)
    func webView(_ webView: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin, initiatedByFrame frame: WKFrameInfo, type: WKMediaCaptureType, decisionHandler: @escaping (WKPermissionDecision) -> Void) {
        decisionHandler(origin.protocol == POSViewController.scheme ? .grant : .prompt)
    }

    // MARK: - asynchronous calls (window.__posCb)
    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.frameInfo.request.url?.scheme == POSViewController.scheme,
              let o = message.body as? [String: Any], let m = o["m"] as? String else { return }
        let id = (o["id"] as? NSNumber)?.intValue ?? -1
        var args: [String: Any] = [:]
        if let s = o["args"] as? String, let d = s.data(using: .utf8), let a = try? JSONSerialization.jsonObject(with: d) as? [String: Any] { args = a }
        Task { @MainActor in
            let out: String
            do { out = try await dispatch(id: id, m, args) } catch { out = POSDatabase.json(["ok": false, "error": error.localizedDescription]) }
            if out != "" { reply(id, out) }
        }
    }

    private func reply(_ id: Int, _ json: String) {
        guard id >= 0 else { return }
        web.evaluateJavaScript("window.__posCb&&window.__posCb(\(id),\(POSDatabase.json(json)))", completionHandler: nil)
    }

    private static func ok(_ extra: [String: Any] = [:]) -> String { POSDatabase.json(["ok": true].merging(extra) { a, _ in a }) }

    @MainActor
    private func dispatch(id: Int, _ m: String, _ a: [String: Any]) async throws -> String {
        func s(_ k: String) -> String { (a[k] as? String) ?? "" }
        func bytes(_ k: String) -> Data { Data(base64Encoded: s(k), options: .ignoreUnknownCharacters) ?? Data() }
        switch m {
        case "tcp":
            try await Printer.tcp(host: s("host"), port: (a["port"] as? NSNumber)?.intValue ?? 9100, data: bytes("b64"))
            return POSViewController.ok()
        case "bt", "btDevices":
            return POSDatabase.json(["ok": false, "error": "On iPad, receipt printers connect by network (Wi-Fi / Ethernet, IP address) or AirPrint. Bluetooth receipt printers are not supported by iPadOS."])
        case "openBtSettings":
            if let u = URL(string: UIApplication.openSettingsURLString) { await UIApplication.shared.open(u) }
            return POSViewController.ok()
        case "printHtml":
            Printer.printHTML(s("html"), title: a["title"] as? String ?? "Store POS", from: self)
            return POSViewController.ok()
        case "saveFile":
            let name = s("name").replacingOccurrences(of: "[\\\\/:*?\"<>|]", with: "_", options: .regularExpression)
            return await export(name: name.isEmpty ? "StorePOS.txt" : name, data: bytes("b64"))
        case "saveInternal":
            let dirName = (a["dir"] as? String ?? "files").filter { $0.isLetter || $0.isNumber || $0 == "_" || $0 == "-" }
            let dir = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0].appendingPathComponent(dirName.isEmpty ? "files" : dirName)
            try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
            let safe = s("name").replacingOccurrences(of: "[^\\w. -]", with: "_", options: .regularExpression)
            let f = dir.appendingPathComponent("\(Int(Date().timeIntervalSince1970 * 1000))-\(safe)")
            try bytes("b64").write(to: f)
            return POSViewController.ok(["path": f.path])
        case "backup":
            let fmt = DateFormatter(); fmt.locale = Locale(identifier: "en_US_POSIX"); fmt.dateFormat = "yyyy-MM-dd-HHmm"
            return await export(name: "pos-backup-\(fmt.string(from: Date())).db", data: try db.fileBytes())
        case "restore":
            return await pickRestore()
        case "http":
            return try await httpCall(a)
        case "checkUpdate":
            return POSDatabase.json(try await files.checkUpdate())
        case "downloadUpdate":
            let r = try await files.downloadUpdate { db.backup(tag: "before-update") }
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.9) { [weak self] in self?.web.reload() }
            return POSDatabase.json(r)
        case "undoUpdate":
            let r = try files.undoUpdate()
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.6) { [weak self] in self?.web.reload() }
            return POSDatabase.json(r)
        default:
            return POSDatabase.json(["ok": false, "error": "Unknown action \(m)"])
        }
    }

    /// Talking to the store PC on the local network (pairing and sync), same as Android's "http" call.
    private func httpCall(_ a: [String: Any]) async throws -> String {
        guard let u = URL(string: (a["url"] as? String) ?? "") else { throw POSError("Bad address") }
        let to = Double((a["timeout"] as? NSNumber)?.intValue ?? 20000) / 1000
        var r = URLRequest(url: u, cachePolicy: .reloadIgnoringLocalAndRemoteCacheData, timeoutInterval: to)
        let method = (a["method"] as? String) ?? "GET"
        r.httpMethod = method
        if let h = a["headers"] as? [String: Any] { for (k, v) in h { r.setValue("\(v)", forHTTPHeaderField: k) } }
        if let body = a["body"] as? String, !body.isEmpty, method != "GET" { r.httpBody = body.data(using: .utf8) }
        let cfg = URLSessionConfiguration.ephemeral
        cfg.timeoutIntervalForRequest = to
        let (d, resp) = try await URLSession(configuration: cfg).data(for: r)
        return POSViewController.ok(["status": (resp as? HTTPURLResponse)?.statusCode ?? 0, "body": String(data: d, encoding: .utf8) ?? ""])
    }

    // MARK: - files (the Files app)
    private func export(name: String, data: Data) async -> String {
        let tmp = FileManager.default.temporaryDirectory.appendingPathComponent(name)
        do { try data.write(to: tmp, options: .atomic) } catch { return POSDatabase.json(["ok": false, "error": error.localizedDescription]) }
        return await withCheckedContinuation { (c: CheckedContinuation<String, Never>) in
            pickerIsRestore = false
            pickerReply = { c.resume(returning: $0) }
            let p = UIDocumentPickerViewController(forExporting: [tmp], asCopy: true)
            p.delegate = self
            present(p, animated: true)
        }
    }

    private func pickRestore() async -> String {
        await withCheckedContinuation { (c: CheckedContinuation<String, Never>) in
            pickerIsRestore = true
            pickerReply = { c.resume(returning: $0) }
            let p = UIDocumentPickerViewController(forOpeningContentTypes: [.data, .item], asCopy: true)
            p.delegate = self
            present(p, animated: true)
        }
    }

    func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
        let done = pickerReply; pickerReply = nil
        guard let url = urls.first else { done?("{\"ok\":false,\"canceled\":true}"); return }
        if !pickerIsRestore { done?(POSViewController.ok(["path": "Files: " + url.lastPathComponent])); return }
        let access = url.startAccessingSecurityScopedResource()
        defer { if access { url.stopAccessingSecurityScopedResource() } }
        guard let b = try? Data(contentsOf: url), b.count > 100, String(data: b.prefix(15), encoding: .ascii) == "SQLite format 3" else {
            done?("{\"ok\":false,\"error\":\"That is not a Store POS backup (.db) file\"}"); return
        }
        do {
            try db.replace(with: b)
            done?("{\"ok\":true}")
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.8) { [weak self] in self?.web.reload() }
        } catch { done?(POSDatabase.json(["ok": false, "error": error.localizedDescription])) }
    }

    func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) {
        let done = pickerReply; pickerReply = nil
        done?("{\"ok\":false,\"canceled\":true}")
    }

    // MARK: - serving storepos://app/... from the app's files
    func webView(_ webView: WKWebView, start urlSchemeTask: WKURLSchemeTask) {
        guard let url = urlSchemeTask.request.url, let f = files.file(for: url.path), let d = try? Data(contentsOf: f) else {
            let r = HTTPURLResponse(url: urlSchemeTask.request.url ?? POSViewController.startURL, statusCode: 404, httpVersion: "HTTP/1.1", headerFields: ["Content-Type": "text/plain"])!
            urlSchemeTask.didReceive(r); urlSchemeTask.didReceive(Data()); urlSchemeTask.didFinish()
            return
        }
        let mime = WebFiles.mime(f.lastPathComponent)
        let text = mime.hasPrefix("text") || mime.contains("javascript") || mime.contains("json")
        let r = HTTPURLResponse(url: url, statusCode: 200, httpVersion: "HTTP/1.1", headerFields: [
            "Content-Type": text ? "\(mime); charset=utf-8" : mime, "Content-Length": "\(d.count)", "Cache-Control": "no-cache",
        ])!
        urlSchemeTask.didReceive(r)
        urlSchemeTask.didReceive(d)
        urlSchemeTask.didFinish()
    }

    func webView(_ webView: WKWebView, stop urlSchemeTask: WKURLSchemeTask) { }

    // links to websites open in Safari; the POS itself stays inside
    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let u = navigationAction.request.url else { decisionHandler(.cancel); return }
        if u.scheme == POSViewController.scheme || u.scheme == "about" || u.scheme == "blob" || u.scheme == "data" { decisionHandler(.allow); return }
        if navigationAction.targetFrame == nil || navigationAction.navigationType == .linkActivated {
            UIApplication.shared.open(u); decisionHandler(.cancel); return
        }
        decisionHandler(.allow)
    }

    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for navigationAction: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let u = navigationAction.request.url, u.scheme == "https" || u.scheme == "http" { UIApplication.shared.open(u) }
        return nil
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { webView.reload() }

    /// App Store screenshots only (launch argument `-posDemo YES`): fills the first-start setup with a made-up store
    /// "Demo Market" (owner PIN 1234), loads the sample items, signs in and opens the register. Never used otherwise.
    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        guard UserDefaults.standard.bool(forKey: "posDemo") else { return }
        let screen = UserDefaults.standard.string(forKey: "posScreen") ?? "register"
        let js = """
        (async function () {
          const w = ms => new Promise(r => setTimeout(r, ms));
          for (let i = 0; i < 60 && typeof S === 'undefined'; i++) await w(250);
          await w(800);
          const su = document.getElementById('su_name');
          if (su) {
            const set = (id, v) => { const e = document.getElementById(id); if (e) e.value = v; };
            set('su_name', 'Demo Market'); set('su_addr', '100 Main Street, Springfield'); set('su_phone', '(555) 010-0100');
            set('su_tax', '7'); set('su_owner', 'Owner'); set('su_pin', '1234'); set('su_pin2', '1234');
            document.querySelector('[data-a=setupDone]').click();
            await w(1500);
          }
          if (!S.products.length && typeof seedProducts === 'function') {
            const cats = new Set(S.settings.categories.map(c => c.name));
            for (const p of seedProducts()) { delete p.sample; if (!cats.has(p.cat)) { cats.add(p.cat); S.settings.categories.push({ name: p.cat, color: '#4a5a75' }); } await DB.put('products', p); S.products.push(p); }
            await DB.put('kv', clone(S.settings), 'settings');
            reindex();
          }
          S.user = S.users[0]; S.screen = '\(screen)'; render();
        })();
        """
        webView.evaluateJavaScript(js, completionHandler: nil)
    }
}

/// WebKit keeps its message handler alive; this stops that from keeping the screen alive forever.
private final class WeakHandler: NSObject, WKScriptMessageHandler {
    weak var target: WKScriptMessageHandler?
    init(_ t: WKScriptMessageHandler) { target = t }
    func userContentController(_ u: WKUserContentController, didReceive m: WKScriptMessage) { target?.userContentController(u, didReceive: m) }
}

/// Receipt printing: raw ESC/POS to a network printer (port 9100), and AirPrint for pages.
enum Printer {
    static func tcp(host: String, port: Int, data: Data) async throws {
        guard !host.isEmpty, let p = NWEndpoint.Port(rawValue: UInt16(clamping: port)) else { throw POSError("Type the printer's IP address in Settings → Printers & Drawer") }
        let conn = NWConnection(host: NWEndpoint.Host(host), port: p, using: .tcp)
        defer { conn.cancel() }
        try await withCheckedThrowingContinuation { (c: CheckedContinuation<Void, Error>) in
            var finished = false
            let finish: (Error?) -> Void = { e in
                if finished { return }
                finished = true
                if let e = e { c.resume(throwing: e) } else { c.resume() }
            }
            conn.stateUpdateHandler = { st in
                switch st {
                case .ready:
                    conn.send(content: data, completion: .contentProcessed { e in
                        if let e = e { finish(e); return }
                        DispatchQueue.global().asyncAfter(deadline: .now() + 0.25) { finish(nil) }
                    })
                case .failed(let e): finish(e)
                case .waiting(let e): finish(POSError("Can't reach the printer at \(host): \(e.localizedDescription)"))
                default: break
                }
            }
            conn.start(queue: .global())
            DispatchQueue.global().asyncAfter(deadline: .now() + 7) { finish(POSError("The printer at \(host) did not answer")) }
        }
    }

    @MainActor
    static func printHTML(_ html: String, title: String, from vc: UIViewController) {
        let pc = UIPrintInteractionController.shared
        let info = UIPrintInfo(dictionary: nil)
        info.jobName = title
        info.outputType = .general
        pc.printInfo = info
        pc.printFormatter = UIMarkupTextPrintFormatter(markupText: html)
        if UIDevice.current.userInterfaceIdiom == .pad {
            pc.present(from: CGRect(x: vc.view.bounds.midX, y: vc.view.bounds.midY, width: 1, height: 1), in: vc.view, animated: true)
        } else {
            pc.present(animated: true)
        }
    }
}
