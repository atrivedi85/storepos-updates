import UIKit

final class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?
    private var root: PdfViewController?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        guard let windowScene = scene as? UIWindowScene else { return }
        let vc = PdfViewController()
        root = vc
        let w = UIWindow(windowScene: windowScene)
        w.rootViewController = vc
        w.makeKeyAndVisible()
        window = w
        // "Open with PdfStudio" at launch
        if let url = connectionOptions.urlContexts.first?.url { vc.openIncoming(url) }
    }

    // "Open with PdfStudio" while the app is already running
    func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
        if let url = URLContexts.first?.url { root?.openIncoming(url) }
    }
}
