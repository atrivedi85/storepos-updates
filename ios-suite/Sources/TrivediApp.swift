import SwiftUI

/// "Trivedi": Ledger Desk, PdfStudio and TrivediAI in one app, with one sign-in. Each app is the website's own page in
/// its own web view; Home, the bars, the sign-in handling, files and the lock are the app's own.
@main
struct TrivediApp: App {
    @StateObject private var model = AppModel()

    var body: some Scene {
        WindowGroup {
            RootView(model: model)
                .task { await model.start() }
        }
    }
}
