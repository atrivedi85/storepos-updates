import SwiftUI
import UIKit
import WebKit
import QuickLook

/// The frame around everything: a slim bar on top, the pages, and the switcher (bar at the bottom on a phone,
/// a rail on the left on a wide screen).
struct RootView: View {
    @ObservedObject var model: AppModel
    @Environment(\.horizontalSizeClass) private var width
    @Environment(\.scenePhase) private var phase
    @State private var typing = false

    var body: some View {
        let rail = width == .regular
        ZStack {
            Theme.night.ignoresSafeArea()
            HStack(spacing: 0) {
                if model.switcher && rail { Switcher(model: model, vertical: true) }
                VStack(spacing: 0) {
                    if model.screen != .home && model.screen != .loading { TopBar(model: model) }
                    content
                    if let file = model.saved { SavedBar(model: model, file: file) }
                    if model.switcher && !rail && !typing { Switcher(model: model, vertical: false) }
                }
            }
            if model.locked || (model.lockOn && phase != .active) { LockView(model: model) }
        }
        .tint(Theme.amber)
        .preferredColorScheme(.dark)
        .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillShowNotification)) { _ in typing = true }
        .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillHideNotification)) { _ in typing = false }
        .onChange(of: phase) { p in model.phaseChanged(p) }
        .onOpenURL { model.receive($0) }
        .sheet(item: $model.popup, onDismiss: { model.popupClosed() }) { pane in PopupView(model: model, pane: pane) }
        .sheet(item: $model.preview) { file in QuickLookView(url: file.url).ignoresSafeArea() }
        .confirmationDialog(model.asking?.title ?? "", isPresented: Binding(get: { model.asking != nil }, set: { if !$0 { model.asking = nil } }),
                            titleVisibility: .visible, presenting: model.asking) { ask in
            switch ask {
            case .signOut:
                Button("Sign out", role: .destructive) { model.signOut() }
                Button("Stay signed in", role: .cancel) {}
            case .privacy:
                Button("PdfStudio privacy policy") { model.openPage("/pdfstudio-privacy") }
                Button("TrivediAI privacy policy") { model.openPage("/ai/privacy") }
                Button("Delete my account", role: .destructive) { model.openPage("/delete-account") }
                Button("Cancel", role: .cancel) {}
            case .openWith(let targets):
                ForEach(targets) { t in Button(t == .pdf ? "Open in PdfStudio" : "Add to a TrivediAI chat") { model.deliver(to: t) } }
                Button("Cancel", role: .cancel) { model.dropIncoming() }
            case .report(let words):
                Button("Write the report e-mail") { model.report(words) }
                Button("Cancel", role: .cancel) {}
            }
        } message: { ask in
            if let m = ask.message { Text(m) }
        }
        .alert(model.problem ?? "", isPresented: Binding(get: { model.problem != nil }, set: { if !$0 { model.problem = nil } })) {
            Button("OK", role: .cancel) {}
        }
    }

    /// Every page that was opened stays in the tree (only hidden), so a half-edited PDF or a half-typed question is kept.
    private var content: some View {
        ZStack {
            if let g = model.gate { PaneView(pane: g, shown: model.screen == .signIn) }
            if let p = model.page { PaneView(pane: p, shown: model.screen == .page) }
            ForEach(Tool.allCases) { t in
                if let p = model.panes[t] { PaneView(pane: p, shown: model.screen == .tool && model.current == t) }
            }
            if model.screen == .home { HomeView(model: model).transition(.opacity) }
            if model.screen == .loading { LoadingView() }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }
}

struct LoadingView: View {
    var body: some View {
        VStack(spacing: 8) {
            Image("LaunchMark").accessibilityLabel("Trivedi")
            Text("Opening your apps").font(.subheadline).foregroundColor(Theme.mist)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(Theme.night)
    }
}

struct TopBar: View {
    @ObservedObject var model: AppModel

    var body: some View {
        HStack(spacing: 4) {
            if model.screen == .page {
                icon("chevron.left", "Back") { model.leavePage() }
            } else if model.screen == .tool && !model.switcher {
                Button { model.showHome() } label: {
                    Image("TabHome").resizable().frame(width: 22, height: 22).foregroundColor(Theme.paper).frame(width: 44, height: 44)
                }
                .buttonStyle(PressStyle()).accessibilityLabel("Home")
            }
            if model.screen == .tool && model.switcher {
                Image(Theme.picture(model.current)).resizable().frame(width: 24, height: 24)
                    .clipShape(RoundedRectangle(cornerRadius: 5, style: .continuous)).padding(.leading, 12).accessibilityHidden(true)
            }
            Text(title).font(.headline).foregroundColor(Theme.paper).padding(.leading, 8).lineLimit(1).accessibilityAddTraits(.isHeader)
            Spacer(minLength: 0)
            MoreMenu(model: model)
        }
        .padding(.horizontal, 4)
        .frame(minHeight: 48)
        .background(Theme.surface.ignoresSafeArea(edges: .top))
        .dynamicTypeSize(...DynamicTypeSize.xxxLarge)
    }

    private var title: String {
        switch model.screen {
        case .tool: return model.current.title
        case .page: return "My account"
        case .signIn: return "Sign in to Trivedi"
        default: return ""
        }
    }

    private func icon(_ name: String, _ label: String, _ run: @escaping () -> Void) -> some View {
        Button(action: run) { Image(systemName: name).font(.body.weight(.semibold)).foregroundColor(Theme.paper).frame(width: 44, height: 44) }
            .buttonStyle(PressStyle()).accessibilityLabel(label)
    }
}

struct MoreMenu: View {
    @ObservedObject var model: AppModel

    var body: some View {
        Menu {
            if model.screen == .tool || model.screen == .signIn || model.screen == .page {
                Button { model.reloadCurrent() } label: { Label("Reload this page", systemImage: "arrow.clockwise") }
            }
            if model.screen != .signIn {
                Button { model.openAccount() } label: { Label("My account", systemImage: "person") }
                if AppAuth.status() == "ok" {
                    Toggle(isOn: Binding(get: { model.lockOn }, set: { model.setLock($0) })) { Label("App lock", systemImage: "lock") }
                }
            }
            if model.screen == .tool && model.current == .ai {
                Button { model.asking = .report("") } label: { Label("Report a problem with an answer", systemImage: "exclamationmark.bubble") }
            }
            Button { model.asking = .privacy } label: { Label("Privacy and delete account", systemImage: "hand.raised") }
            if model.screen != .signIn {
                Button(role: .destructive) { model.asking = .signOut } label: { Label("Sign out", systemImage: "rectangle.portrait.and.arrow.right") }
            }
        } label: {
            Image(systemName: "ellipsis.circle").font(.title3).foregroundColor(Theme.paper).frame(width: 44, height: 44).contentShape(Rectangle())
        }
        .accessibilityLabel("Account, settings and sign out")
    }
}

struct Switcher: View {
    @ObservedObject var model: AppModel
    let vertical: Bool

    var body: some View {
        let layout = vertical ? AnyLayout(VStackLayout(spacing: 8)) : AnyLayout(HStackLayout(spacing: 0))
        layout {
            item(nil)
            ForEach(model.enabled) { item($0) }
            if vertical { Spacer(minLength: 0) }
        }
        .padding(.vertical, vertical ? 12 : 6)
        .frame(width: vertical ? 96 : nil)
        .frame(maxWidth: vertical ? nil : .infinity)
        .background(Theme.surface.ignoresSafeArea(edges: vertical ? [.leading, .vertical] : .bottom))
        .dynamicTypeSize(...DynamicTypeSize.xLarge)
    }

    private func item(_ t: Tool?) -> some View {
        let here = t != nil && model.screen == .tool && model.current == t
        let name = t?.title ?? "Home"
        return Button {
            if let t = t { model.open(t) } else { model.showHome() }
        } label: {
            VStack(spacing: 4) {
                Image(t.map(Theme.mark) ?? "TabHome").resizable().frame(width: 22, height: 22)
                    .frame(width: 60, height: 32)
                    .background(here ? Theme.amber.opacity(0.16) : .clear, in: Capsule())
                Text(name).font(.caption.weight(here ? .semibold : .regular)).lineLimit(1).minimumScaleFactor(0.8)
            }
            .foregroundColor(here || (t == nil && model.screen == .home) ? Theme.amber : Theme.mist)
            .frame(maxWidth: .infinity, minHeight: 52)
            .contentShape(Rectangle())
        }
        .buttonStyle(PressStyle())
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(name)
        .accessibilityAddTraits(here || (t == nil && model.screen == .home) ? [.isButton, .isSelected] : .isButton)
        .accessibilityIdentifier("tab-\(t?.rawValue ?? "home")")
    }
}

/// "Saved" after a download, with Open and Share.
struct SavedBar: View {
    @ObservedObject var model: AppModel
    let file: SavedFile

    var body: some View {
        HStack(spacing: 8) {
            VStack(alignment: .leading, spacing: 2) {
                Text("Saved in Files, in the Trivedi folder").font(.subheadline.weight(.semibold)).foregroundColor(Theme.paper)
                Text(file.url.lastPathComponent).font(.caption).foregroundColor(Theme.mist).lineLimit(1)
            }
            Spacer(minLength: 0)
            button("Open") { model.preview = file }
            button("Share") { model.share([file.url]) }
            Button { model.saved = nil } label: { Image(systemName: "xmark").foregroundColor(Theme.mist).frame(width: 44, height: 44) }
                .buttonStyle(PressStyle()).accessibilityLabel("Close")
        }
        .padding(.leading, 16).padding(.trailing, 4).padding(.vertical, 6)
        .background(Theme.raised, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
        .padding(8)
    }

    private func button(_ words: String, _ run: @escaping () -> Void) -> some View {
        Button(action: run) { Text(words).font(.subheadline.weight(.semibold)).foregroundColor(Theme.amber).frame(minWidth: 44, minHeight: 44) }
            .buttonStyle(PressStyle())
    }
}

struct LockView: View {
    @ObservedObject var model: AppModel

    var body: some View {
        VStack(spacing: 24) {
            Image("LaunchMark").accessibilityHidden(true)
            if model.locked {
                Text("Trivedi is locked").font(.title3.weight(.semibold)).foregroundColor(Theme.paper)
                Button { model.unlock() } label: { MainButtonLabel(words: "Unlock") }.buttonStyle(PressStyle())
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(Theme.night.ignoresSafeArea())
    }
}

/// One web page with its own loading line, first-load cover and "can't reach" screen.
struct PaneView: View {
    @ObservedObject var pane: WebPane
    let shown: Bool

    var body: some View {
        ZStack(alignment: .top) {
            WebContainer(web: pane.web)
            if !pane.loadedOnce && !pane.failed {
                VStack(spacing: 16) {
                    ProgressView().tint(Theme.mist)
                    Text("Opening \(pane.tool?.title ?? "trivedipos.com")").font(.subheadline).foregroundColor(Theme.mist)
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .background(Theme.night)
            }
            if pane.loading && !pane.failed {
                GeometryReader { g in Theme.amber.frame(width: g.size.width * max(0.05, pane.progress)) }
                    .frame(height: 2).accessibilityHidden(true)
            }
            if pane.failed { OfflineView(online: pane.online) { pane.tryAgain() } }
        }
        .opacity(shown ? 1 : 0)
        .allowsHitTesting(shown)
        .accessibilityHidden(!shown)
        .zIndex(shown ? 1 : 0)
    }
}

struct OfflineView: View {
    let online: Bool
    let again: () -> Void

    var body: some View {
        ScrollView {
            VStack(spacing: 0) {
                Image(systemName: "wifi.slash").font(.system(size: 28)).foregroundColor(Theme.mist)
                    .frame(width: 72, height: 72).background(Theme.surface, in: Circle()).accessibilityHidden(true)
                Text(online ? "trivedipos.com is not answering" : "You're offline")
                    .font(.title3.weight(.semibold)).foregroundColor(Theme.paper).padding(.top, 20)
                Text(online ? "Wait a minute, then tap Try again." : "Check Wi-Fi or mobile data, then tap Try again.")
                    .font(.subheadline).foregroundColor(Theme.mist).padding(.top, 8)
                Button(action: again) { MainButtonLabel(words: "Try again") }.buttonStyle(PressStyle()).padding(.top, 24)
            }
            .multilineTextAlignment(.center)
            .padding(32)
            .padding(.top, 80)
            .frame(maxWidth: .infinity)
        }
        .background(Theme.night)
    }
}

struct WebContainer: UIViewRepresentable {
    let web: WKWebView

    func makeUIView(context: Context) -> UIView {
        let box = UIView()
        box.backgroundColor = Theme.nightUI
        attach(box)
        return box
    }

    func updateUIView(_ box: UIView, context: Context) { if web.superview !== box { attach(box) } }

    private func attach(_ box: UIView) {
        box.subviews.forEach { $0.removeFromSuperview() }
        web.frame = box.bounds
        web.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        box.addSubview(web)
    }
}

/// A window a page opened (a web page the AI wrote, a full-size picture, a document preview).
struct PopupView: View {
    @ObservedObject var model: AppModel
    @ObservedObject var pane: WebPane

    var body: some View {
        VStack(spacing: 0) {
            HStack {
                Text("Preview").font(.headline).foregroundColor(Theme.paper).accessibilityAddTraits(.isHeader)
                Spacer()
                Button { model.popup = nil } label: {
                    Text("Done").font(.body.weight(.semibold)).foregroundColor(Theme.amber).frame(minWidth: 44, minHeight: 44)
                }
                .buttonStyle(PressStyle())
            }
            .padding(.horizontal, 16).padding(.vertical, 4)
            .background(Theme.surface)
            PaneView(pane: pane, shown: true)
        }
        .background(Theme.night.ignoresSafeArea())
        .preferredColorScheme(.dark)
    }
}

struct QuickLookView: UIViewControllerRepresentable {
    let url: URL
    final class Source: NSObject, QLPreviewControllerDataSource {
        var url: URL
        init(_ url: URL) { self.url = url }
        func numberOfPreviewItems(in controller: QLPreviewController) -> Int { 1 }
        func previewController(_ controller: QLPreviewController, previewItemAt index: Int) -> QLPreviewItem { url as NSURL }
    }
    func makeCoordinator() -> Source { Source(url) }
    func makeUIViewController(context: Context) -> UINavigationController {
        let q = QLPreviewController()
        q.dataSource = context.coordinator
        return UINavigationController(rootViewController: q)
    }
    func updateUIViewController(_ c: UINavigationController, context: Context) {}
}
