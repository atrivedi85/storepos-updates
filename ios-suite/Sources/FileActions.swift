import UIKit
import WebKit

/// Share sheet, "Save to Files" and printing.
@MainActor
final class FileActions: NSObject, UIDocumentPickerDelegate, WKNavigationDelegate {
    private var savedReply: ((Bool, String) -> Void)?
    private var savingName = ""
    private var printing: WKWebView?
    private var printingName = ""

    static func tempFile(name: String, data: Data) -> URL? {
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
        do {
            try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
            let url = dir.appendingPathComponent(Logic.fileName(name, url: nil, mime: nil))
            try data.write(to: url)
            return url
        } catch { return nil }
    }

    private func centre(_ v: UIView) -> CGRect { CGRect(x: v.bounds.midX, y: v.bounds.midY, width: 1, height: 1) }

    func share(_ items: [Any]) {
        guard let top = Presenter.top else { return }
        let vc = UIActivityViewController(activityItems: items, applicationActivities: nil)
        if let pop = vc.popoverPresentationController {
            pop.sourceView = top.view
            pop.sourceRect = centre(top.view)
            pop.permittedArrowDirections = []
        }
        top.present(vc, animated: true)
    }

    /// The "Save to Files" screen; `done` gets (true, file name) or (false, "Cancelled").
    func saveToFiles(_ url: URL, done: @escaping (Bool, String) -> Void) {
        guard let top = Presenter.top else { done(false, "Could not save."); return }
        savedReply = done
        savingName = url.lastPathComponent
        let p = UIDocumentPickerViewController(forExporting: [url], asCopy: true)
        p.delegate = self
        top.present(p, animated: true)
    }

    func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
        savedReply?(true, urls.first?.lastPathComponent ?? savingName); savedReply = nil
    }
    func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) { savedReply?(false, "Cancelled"); savedReply = nil }

    private func present(_ pic: UIPrintInteractionController, done: @escaping () -> Void) {
        let handler: UIPrintInteractionController.CompletionHandler = { _, _, _ in done() }
        if UIDevice.current.userInterfaceIdiom == .pad, let v = Presenter.top?.view {
            pic.present(from: centre(v), in: v, animated: true, completionHandler: handler)
        } else {
            pic.present(animated: true, completionHandler: handler)
        }
    }

    private func controller(_ name: String) -> UIPrintInteractionController {
        let pic = UIPrintInteractionController.shared
        let info = UIPrintInfo(dictionary: nil)
        info.outputType = .general
        info.jobName = name
        pic.printInfo = info
        pic.printingItem = nil
        pic.printFormatter = nil
        return pic
    }

    func printData(_ data: Data, name: String) {
        let pic = controller(name)
        pic.printingItem = data
        present(pic) {}
    }

    /// window.print() on a page: print it with its print styles.
    func printPage(_ web: WKWebView, name: String, done: @escaping () -> Void) {
        let pic = controller(name)
        pic.printFormatter = web.viewPrintFormatter()
        present(pic, done: done)
    }

    /// A document card's own HTML (made by the AI): drawn off screen with scripts off, then printed.
    func printHTML(_ html: String, name: String) {
        let cfg = WKWebViewConfiguration()
        cfg.defaultWebpagePreferences.allowsContentJavaScript = false
        cfg.websiteDataStore = .nonPersistent()
        let w = WKWebView(frame: CGRect(x: 0, y: 0, width: 794, height: 1123), configuration: cfg)
        w.navigationDelegate = self
        printing = w
        printingName = name
        w.loadHTMLString(html, baseURL: nil)
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        guard webView === printing else { return }
        printPage(webView, name: printingName) { [weak self] in self?.printing = nil }
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        decisionHandler(action.request.url?.scheme == "about" ? .allow : .cancel)
    }
}
