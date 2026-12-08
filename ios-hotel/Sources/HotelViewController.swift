import UIKit

/// Hotel Desk: https://trivedipos.com/hotel/ in a web view, plus window.HotelIOS (same calls as the Android app's window.HotelAndroid).
final class HotelViewController: WebHostViewController {
    private var scanning = false

    init() {
        super.init(config: HostConfig(
            appName: "Hotel Desk",
            startURL: URL(string: "https://trivedipos.com/hotel/")!,
            host: "trivedipos.com",
            pathPrefix: "/hotel",
            bridgeName: "HotelIOS",
            handlerName: "hotelBridge",
            uaName: "HotelDeskIOS",
            background: UIColor(red: 0.043, green: 0.078, blue: 0.141, alpha: 1),
            lockAfter: 120,
            keychainService: "com.trivedipos.hoteldesk.session",
            cookieName: "hd_s",
            cookiePath: "/hotel",
            cookieMaxAge: 14 * 86400,
            cookieSameSite: .sameSiteStrict,
            alsoKeep: [KeptCookie(name: "ld_s", path: "/", maxAge: 30 * 86400)]))
    }

    required init?(coder: NSCoder) { fatalError("not used") }

    // The page calls these like plain functions, so the values it asks for are cached in `st` when the page loads.
    override func bridgeObjectJS() -> String {
        """
        {
          getVersion:function(){return String(st.version||'');},
          biometricStatus:function(){return String(st.bio||'unavailable');},
          setAppLock:function(on){st.lock=!!on&&st.bio==='ok';post('setAppLock',!!on);},
          getAppLock:function(){return !!st.lock&&st.bio==='ok';},
          saveSession:function(){post('saveSession');},
          clearSession:function(){post('clearSession');},
          scanId:function(){post('scanId');},
          print:function(){post('print');}
        }
        """
    }

    override func handleBridge(_ method: String, _ arg: Any?) {
        switch method {
        case "saveSession": captureSessionFromCookie()
        case "clearSession": forgetSession()
        case "scanId": startScan()
        case "print": printPage()
        default: super.handleBridge(method, arg)
        }
    }

    // MARK: - printing (Dec 8): WKWebView has no window.print(), so the page asks the app. The page has already put the report into
    // its #print area and the print style shows only that. AirPrint printers, or Save to Files as PDF from the share button.

    private func printPage() {
        let pc = UIPrintInteractionController.shared
        let info = UIPrintInfo(dictionary: nil)
        info.outputType = .general
        info.jobName = "Hotel Desk"
        pc.printInfo = info
        pc.printFormatter = webView.viewPrintFormatter()
        if UIDevice.current.userInterfaceIdiom == .pad {
            let r = CGRect(x: view.bounds.midX, y: view.bounds.midY, width: 1, height: 1)
            pc.present(from: r, in: view, animated: true, completionHandler: nil)
        } else {
            pc.present(animated: true, completionHandler: nil)
        }
    }

    // MARK: - ID barcode

    private func startScan() {
        guard !scanning else { return }
        scanning = true
        let vc = ScannerViewController()
        vc.modalPresentationStyle = .fullScreen
        vc.onResult = { [weak self] text, error in
            self?.scanning = false
            self?.deliverScan(text: text, error: error)
        }
        topViewController().present(vc, animated: true)
    }

    /// window.hotelAndroidScan(text, error): text on success, ('', 'Cancelled') or ('', message) otherwise.
    private func deliverScan(text: String, error: String) {
        let t = Self.jsonString(text), e = Self.jsonString(error)
        callPage("window.hotelAndroidScan&&window.hotelAndroidScan(\(t),\(e))")
    }
}
