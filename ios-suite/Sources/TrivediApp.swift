import SwiftUI
import UIKit

/// "Trivedi": Ledger Desk, PdfStudio and TrivediAI in one app, with one sign-in. Each app is the website's own page in
/// its own web view; Home, the bars, the sign-in handling, files and the lock are the app's own.
@main
struct TrivediApp: App {
    @UIApplicationDelegateAdaptor(Orientation.self) private var orientation
    @StateObject private var model = AppModel()

    var body: some Scene {
        WindowGroup {
            RootView(model: model)
                .task { await model.start() }
        }
    }
}

/// Which way the screen may turn right now.
final class Orientation: NSObject, UIApplicationDelegate {
    @MainActor static var uprightOnly = false

    @MainActor func application(_ application: UIApplication, supportedInterfaceOrientationsFor window: UIWindow?) -> UIInterfaceOrientationMask {
        if Self.uprightOnly { return .portrait }
        return UIDevice.current.userInterfaceIdiom == .pad ? .all : .allButUpsideDown
    }

    @MainActor static func apply() {
        for scene in UIApplication.shared.connectedScenes.compactMap({ $0 as? UIWindowScene }) {
            scene.windows.forEach { $0.rootViewController?.setNeedsUpdateOfSupportedInterfaceOrientations() }
            if uprightOnly { scene.requestGeometryUpdate(.iOS(interfaceOrientations: .portrait)) { _ in } }
        }
    }
}
