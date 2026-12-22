#if DEBUG
import Foundation
import WebKit

/// Only in Debug builds, and only when the app is pointed at the test copy of the website (TRIVEDI_TEST_BASE):
/// lets the screen tests start from a clean phone and open a test page. None of this is in the App Store build.
@MainActor
enum TestSupport {
    private static var env: [String: String] { ProcessInfo.processInfo.environment }
    private static var testing: Bool { Logic.base != Logic.production }
    private static var opened = false

    static func resetIfAsked() async {
        guard testing, env["TRIVEDI_TEST_RESET"] == "1" else { return }
        for name in ["ld_s", "ld_t"] { Keychain.delete(service: "com.trivedipos.suite.session", account: name) }
        for k in ["who", "name", "apps", "last", "applock"] { UserDefaults.standard.removeObject(forKey: k) }
        await WKWebsiteDataStore.default().removeData(ofTypes: WKWebsiteDataStore.allWebsiteDataTypes(), modifiedSince: .distantPast)
        ShareInbox.shared?.clear()
    }

    /// Opens a page of the test website inside TrivediAI's web view, once, after sign-in.
    static func openAsked(_ model: AppModel) {
        guard testing, !opened, let path = env["TRIVEDI_TEST_OPEN"], path.hasPrefix("/ai/"), model.enabled.contains(.ai) else { return }
        opened = true
        model.open(.ai)
        if let u = URL(string: Logic.base + path) { model.panes[.ai]?.load(u) }
    }
}
#endif
