import UIKit
import WebKit
import UniformTypeIdentifiers

/// PdfStudio: https://trivedipos.com/pdfstudio/app/ in a web view, plus window.PdfIOS (same calls as the Android app's window.PdfAndroid).
final class PdfViewController: WebHostViewController, UIDocumentPickerDelegate {
    /// A file that was opened with "Open with PdfStudio" and not yet taken by the page (JSON {"name","mime","b64"}).
    private var pendingOpened: String = ""
    private var savingName: String = ""
    private static let maxOpenBytes = 60 * 1024 * 1024

    init() {
        super.init(config: HostConfig(
            appName: "PdfStudio",
            startURL: URL(string: "https://trivedipos.com/pdfstudio/app/")!,
            host: "trivedipos.com",
            pathPrefix: "/pdfstudio",
            bridgeName: "PdfIOS",
            handlerName: "pdfBridge",
            uaName: "PdfStudioIOS",
            background: UIColor(red: 0.12, green: 0.13, blue: 0.20, alpha: 1),
            lockAfter: 60,
            keychainService: "com.trivedipos.pdfstudio.session",
            cookieName: "pdfs_session",
            cookiePath: "/pdfstudio",
            cookieMaxAge: 30 * 86400,
            cookieSameSite: .sameSiteLax))
    }

    required init?(coder: NSCoder) { fatalError("not used") }

    override func extraState() -> [String: Any] {
        ["token": savedSession ?? "", "opened": pendingOpened]
    }

    // Values the page reads like plain functions are cached in `st` when the page loads.
    override func bridgeObjectJS() -> String {
        """
        {
          saveFile:function(n,b){post('saveFile',{n:String(n),b:String(b)});},
          shareFile:function(n,b){post('shareFile',{n:String(n),b:String(b)});},
          printPdf:function(b,n){post('printPdf',{b:String(b),n:String(n||'document.pdf')});},
          takeOpenedFile:function(){var o=st.opened||'';st.opened='';if(o){post('openedTaken');}return o;},
          getVersion:function(){return String(st.version||'');},
          saveToken:function(t){t=String(t||'');st.token=t;post('saveToken',t);},
          getToken:function(){return String(st.token||'');},
          clearToken:function(){st.token='';post('clearToken');},
          biometricStatus:function(){return String(st.bio||'unavailable');},
          setAppLock:function(on){st.lock=!!on&&st.bio==='ok';post('setAppLock',!!on);},
          getAppLock:function(){return !!st.lock&&st.bio==='ok';}
        }
        """
    }

    override func handleBridge(_ method: String, _ arg: Any?) {
        switch method {
        case "saveToken":
            if let t = arg as? String { saveSessionValue(t) }
        case "clearToken":
            forgetSession()
        case "openedTaken":
            pendingOpened = ""
            refreshUserScript()
        case "saveFile":
            if let d = arg as? [String: Any], let n = d["n"] as? String, let b = d["b"] as? String { saveFile(name: n, base64: b) }
        case "shareFile":
            if let d = arg as? [String: Any], let n = d["n"] as? String, let b = d["b"] as? String { shareFile(name: n, base64: b) }
        case "printPdf":
            if let d = arg as? [String: Any], let b = d["b"] as? String { printPdf(base64: b, name: (d["n"] as? String) ?? "document.pdf") }
        default:
            super.handleBridge(method, arg)
        }
    }

    // MARK: - save, share, print

    private func tempFile(name: String, base64: String) -> URL? {
        guard let data = Self.decodeBase64(base64) else { return nil }
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
        do {
            try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
            let url = dir.appendingPathComponent(Self.safeFileName(name))
            try data.write(to: url)
            return url
        } catch { return nil }
    }

    private func reportSaved(_ ok: Bool, _ message: String) {
        callPage("window.pdfAndroidSaved&&window.pdfAndroidSaved(\(ok ? "true" : "false"),\(Self.jsonString(message)))")
    }

    /// The iPhone's "Save to Files" screen. Then window.pdfAndroidSaved(ok, message).
    private func saveFile(name: String, base64: String) {
        guard let url = tempFile(name: name, base64: base64) else { reportSaved(false, "The file could not be read"); return }
        savingName = url.lastPathComponent
        let picker = UIDocumentPickerViewController(forExporting: [url], asCopy: true)
        picker.delegate = self
        topViewController().present(picker, animated: true)
    }

    func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
        reportSaved(true, urls.first?.lastPathComponent ?? savingName)
    }

    func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) {
        reportSaved(false, "Cancelled")
    }

    private func shareFile(name: String, base64: String) {
        guard let url = tempFile(name: name, base64: base64) else { return }
        presentShare([url])
    }

    /// AirPrint: the iPhone's print screen (printers, or Save as PDF through the share button there).
    private func printPdf(base64: String, name: String) {
        guard let data = Self.decodeBase64(base64) else { return }
        let pic = UIPrintInteractionController.shared
        let info = UIPrintInfo(dictionary: nil)
        info.outputType = .general
        info.jobName = name
        pic.printInfo = info
        pic.printingItem = data
        if UIDevice.current.userInterfaceIdiom == .pad {
            let r = CGRect(x: view.bounds.midX, y: view.bounds.midY, width: 1, height: 1)
            pic.present(from: r, in: view, animated: true, completionHandler: nil)
        } else {
            pic.present(animated: true, completionHandler: nil)
        }
    }

    // MARK: - "Open with PdfStudio" and photos shared in

    func openIncoming(_ url: URL) {
        loadViewIfNeeded()
        let scoped = url.startAccessingSecurityScopedResource()
        defer { if scoped { url.stopAccessingSecurityScopedResource() } }
        guard let data = try? Data(contentsOf: url), data.count <= Self.maxOpenBytes else { return }
        var name = url.lastPathComponent
        var mime = "application/pdf"
        var bytes = data
        let ext = url.pathExtension.lowercased()
        if ext != "pdf" {
            // A photo: hand over a JPEG the web page can always read (iPhone photos are often HEIC).
            guard let img = UIImage(data: data), let jpg = img.jpegData(compressionQuality: 0.92) else { return }
            bytes = jpg
            mime = "image/jpeg"
            name = (name as NSString).deletingPathExtension + ".jpg"
        }
        let json = Self.jsonString(["name": name, "mime": mime, "b64": bytes.base64EncodedString()])
        pendingOpened = json
        refreshUserScript()
        // The page is already open: tell it (it then calls takeOpenedFile()). Otherwise it takes the file when it loads.
        if isBridgePage(webView?.url) {
            callPage("window.__iosSet&&window.__iosSet({opened:\(Self.jsonString(json))});window.pdfAndroidOpen&&window.pdfAndroidOpen()")
        }
    }
}
