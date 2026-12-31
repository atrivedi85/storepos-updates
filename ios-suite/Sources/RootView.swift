import SwiftUI
import UIKit
import WebKit
import QuickLook

/// The frame around everything. An app's own page is the only header on its screen; below it a standard tab bar
/// (a rail on the left on a wide screen).
struct RootView: View {
    @ObservedObject var model: AppModel
    @Environment(\.horizontalSizeClass) private var width
    @Environment(\.scenePhase) private var phase
    @Environment(\.accessibilityReduceMotion) private var still
    @State private var typing = false
    @State private var afterProfile: (() -> Void)?
    @State private var afterApps: (() -> Void)?

    var body: some View {
        // the whole window: the keyboard makes the free space shorter, not the window
        GeometryReader { g in
            let e = g.safeAreaInsets
            let window = CGSize(width: g.size.width + e.leading + e.trailing, height: g.size.height + e.top + e.bottom)
            screen(Logic.frame(regularWidth: width == .regular, window: window))
                .onChange(of: window.width) { _ in keyboardAgain() }
        }
    }

    /// Opening or closing an iPhone Duo can say "keyboard shows" with no "keyboard hides" after it (seen on the simulator, Dec 31 2026): the
    /// "Apps" row then stayed away. So once the window has its new size, look whether a keyboard is really there.
    private func keyboardAgain() {
        for wait in [0.8, 2.5] {
            DispatchQueue.main.asyncAfter(deadline: .now() + wait) { if typing && !Keys.up { typing = false } }
        }
    }

    private func screen(_ frame: Logic.Frame) -> some View {
        let rail = frame.rail
        return ZStack {
            Theme.night.ignoresSafeArea()
            HStack(spacing: 0) {
                if model.switcher && rail { Rail(model: model, width: frame.railWidth) }
                VStack(spacing: 0) {
                    if model.screen == .page { PageBar(model: model) }
                    content(frame)
                    if let file = model.saved { SavedBar(model: model, file: file) }
                    if model.screen == .signIn, let gate = model.gate {
                        PageFoot(pane: gate) {
                        Button { model.openPage("/trivedi-privacy") } label: {
                            Text("Privacy policy").font(.footnote).foregroundColor(Theme.mist).frame(minWidth: 120, minHeight: 44)
                        }
                        .buttonStyle(PressStyle())
                        }
                    }
                    if model.switcher && !rail && !typing {
                        // inside an app its own page has a bottom bar (or message box): a slim row then, never a second tab bar
                        if model.screen != .tool { TabBar(model: model) }
                        else if let pane = model.panes[model.current] { UnderPage(model: model, pane: pane) }
                        else { AppsRow(model: model) }
                    }
                }
                .background(alignment: .top) { StatusStrip(model: model, around: frame.small) }
            }
            if model.locked || (model.lockOn && phase != .active) { LockView(model: model) }
        }
        .tint(Theme.amber)
        .preferredColorScheme(.dark)
        .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillShowNotification)) { n in if Keys.real(n) { typing = true } }
        .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillHideNotification)) { _ in typing = false }
        .onChange(of: phase) { p in model.phaseChanged(p) }
        .onOpenURL { model.receive($0) }
        .sheet(isPresented: $model.showProfile, onDismiss: { afterProfile?(); afterProfile = nil }) {
            ProfileSheet(model: model) { next in afterProfile = next; model.showProfile = false }
        }
        .sheet(isPresented: $model.showApps, onDismiss: { afterApps?(); afterApps = nil }) {
            AppsList(model: model) { next in afterApps = next; model.showApps = false }
        }
        .sheet(item: $model.popup, onDismiss: { model.popupClosed() }) { pane in PopupView(model: model, pane: pane) }
        .sheet(item: $model.preview) { file in QuickLookView(url: file.url).ignoresSafeArea() }
        .confirmationDialog(model.asking?.title ?? "", isPresented: Binding(get: { model.asking != nil }, set: { if !$0 { model.asking = nil } }),
                            titleVisibility: .visible, presenting: model.asking) { ask in
            switch ask {
            case .signOut:
                Button("Sign out", role: .destructive) { model.signOut() }
                Button("Stay signed in", role: .cancel) {}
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
    private func content(_ frame: Logic.Frame) -> some View {
        ZStack {
            if let g = model.gate { PaneView(pane: g, shown: model.screen == .signIn) }
            if let p = model.page { PaneView(pane: p, shown: model.screen == .page) }
            ForEach(Tool.allCases) { t in
                if let p = model.panes[t] { PaneView(pane: p, shown: model.screen == .tool && model.current == t, frame: frame) }
            }
            if model.screen == .home { HomeView(model: model).transition(.opacity) }
            if model.screen == .loading { LoadingView() }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .animation(still ? nil : .easeOut(duration: 0.16), value: model.screen)
    }
}

/// The keyboard on the screen.
@MainActor
enum Keys {
    /// A notice about a keyboard with no height (none is on the screen) is not one.
    static func real(_ n: Notification) -> Bool {
        ((n.userInfo?[UIResponder.keyboardFrameEndUserInfoKey] as? NSValue)?.cgRectValue.height ?? 300) > 80
    }
    static var up: Bool {
        guard let w = Presenter.window else { return false }
        return w.keyboardLayoutGuide.layoutFrame.height > w.safeAreaInsets.bottom + 80
    }
}

/// The space under a page, in the page's own colour.
struct PageFoot<Content: View>: View {
    @ObservedObject var pane: WebPane
    @ViewBuilder var content: Content
    var body: some View {
        content.frame(maxWidth: .infinity).background(Color(uiColor: pane.topColor ?? Theme.nightUI).ignoresSafeArea(edges: .bottom))
    }
}

/// The strip behind the clock takes the colour of the top of the page under it, so a page's header runs to the top edge.
/// Only dark colours are used (the clock is white); otherwise it stays the app's background.
/// On an open iPhone Duo the clock can also be at the side: there the colour goes all around the page, to the edges of the screen.
struct StatusStrip: View {
    @ObservedObject var model: AppModel
    var around = false

    var body: some View {
        if let pane = model.visiblePane { if around { Around(pane: pane) } else { Strip(pane: pane) } }
    }

    private struct Around: View {
        @ObservedObject var pane: WebPane
        var body: some View { Color(uiColor: pane.topColor ?? Theme.nightUI).ignoresSafeArea().accessibilityHidden(true) }
    }

    private struct Strip: View {
        @ObservedObject var pane: WebPane
        var body: some View {
            GeometryReader { g in
                Color(uiColor: pane.topColor ?? Theme.nightUI)
                    .frame(height: g.safeAreaInsets.top)
                    .offset(y: -g.safeAreaInsets.top)
            }
            .accessibilityHidden(true)
        }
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

/// The only bar the app puts over a page: on My account, the privacy pages and delete account (their own website
/// header is hidden inside the app).
struct PageBar: View {
    @ObservedObject var model: AppModel

    var body: some View {
        ZStack {
            Text(model.pageTitle).font(.headline).foregroundColor(Theme.paper).accessibilityAddTraits(.isHeader)
            HStack {
                Button { model.leavePage() } label: {
                    Image(systemName: "chevron.left").font(.body.weight(.semibold)).foregroundColor(Theme.amber).frame(width: 44, height: 44)
                }
                .buttonStyle(PressStyle()).accessibilityLabel("Back")
                Spacer()
            }
        }
        .padding(.horizontal, 4)
        .frame(minHeight: 44)
        .background(Theme.night)
        .dynamicTypeSize(...DynamicTypeSize.xxxLarge)
    }
}

/// The iPhone's own tab bar, so it looks and behaves like one (large-text viewer, VoiceOver "tab 2 of 4").
struct TabBar: UIViewRepresentable {
    @ObservedObject var model: AppModel

    final class Source: NSObject, UITabBarDelegate {
        var tools: [Tool] = []
        var pick: (Tool?) -> Void = { _ in }
        func tabBar(_ bar: UITabBar, didSelect item: UITabBarItem) { pick(item.tag == 0 ? nil : tools[item.tag - 1]) }
    }

    func makeCoordinator() -> Source { Source() }

    func makeUIView(context: Context) -> UITabBar {
        let bar = UITabBar()
        bar.delegate = context.coordinator
        let a = UITabBarAppearance()
        a.configureWithOpaqueBackground()
        a.backgroundColor = Theme.nightUI
        a.shadowColor = Theme.lineUI
        for l in [a.stackedLayoutAppearance, a.inlineLayoutAppearance, a.compactInlineLayoutAppearance] {
            l.normal.iconColor = Theme.mistUI
            l.normal.titleTextAttributes = [.foregroundColor: Theme.mistUI]
            l.selected.iconColor = Theme.amberUI
            l.selected.titleTextAttributes = [.foregroundColor: Theme.amberUI]
        }
        bar.standardAppearance = a
        bar.scrollEdgeAppearance = a
        bar.tintColor = Theme.amberUI
        bar.unselectedItemTintColor = Theme.mistUI
        bar.setContentHuggingPriority(.required, for: .vertical)
        return bar
    }

    func updateUIView(_ bar: UITabBar, context: Context) {
        let tools = model.enabled
        if context.coordinator.tools != tools || bar.items == nil {
            context.coordinator.tools = tools
            let home = UITabBarItem(title: "Home", image: UIImage(systemName: "house"), tag: 0)
            home.selectedImage = UIImage(systemName: "house.fill")
            bar.items = [home] + tools.enumerated().map { i, t in
                UITabBarItem(title: t.title, image: UIImage(systemName: Theme.symbol(t)), tag: i + 1)
            }
        }
        context.coordinator.pick = { t in if let t = t { model.open(t) } else { model.showHome() } }
        let index = model.screen == .tool ? (tools.firstIndex(of: model.current).map { $0 + 1 }) : model.screen == .home ? 0 : nil
        bar.selectedItem = index.flatMap { bar.items?[$0] }
    }
}

/// Under an app's page on a phone: the "Apps" row, or only the page's colour around the home line while TrivediAI's own tabs
/// (with their "Apps" button) are showing. The rules are in Logic.
struct UnderPage: View {
    @ObservedObject var model: AppModel
    @ObservedObject var pane: WebPane

    var body: some View {
        let has = Logic.pageHasApps(open: model.current, pageTabs: pane.pageTabs.showing, covered: pane.failed || !pane.loadedOnce, phone: true)
        if Logic.appsRowShown(switcher: true, phone: true, pageHasApps: has) { AppsRow(model: model) }
        else { PageFoot(pane: pane) { Color.clear.frame(height: 1) }.accessibilityHidden(true) }
    }
}

/// The "Apps" list as a sheet, for the "Apps" button in TrivediAI's own tabs. The same lines as the "Apps" row's menu.
struct AppsList: View {
    @ObservedObject var model: AppModel
    /// Closes the sheet, then does the thing (so two screens never open over each other).
    let then: (@escaping () -> Void) -> Void

    var body: some View {
        NavigationStack {
            List {
                row("Home", "house") { model.showHome() }
                ForEach(model.enabled) { t in
                    row(Logic.switchLine(t, open: model.current), t == model.current ? "checkmark" : Theme.symbol(t)) { model.open(t) }
                }
                row("Account and settings", "person.crop.circle") { model.showProfile = true }
            }
            .scrollContentBackground(.hidden)
            .background(Theme.night)
            .navigationTitle("Apps")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { model.showApps = false } } }
        }
        .presentationDetents([.medium, .large])
        .tint(Theme.amber)
        .preferredColorScheme(.dark)
    }

    private func row(_ words: String, _ symbol: String, _ run: @escaping () -> Void) -> some View {
        Button { then(run) } label: {
            Label { Text(words).foregroundColor(Theme.paper) } icon: { Image(systemName: symbol).foregroundColor(Theme.amber) }
                .frame(minHeight: 32)
        }
        .listRowBackground(Theme.surface)
    }
}

/// On a phone, inside an app: one slim "Apps" row under the page, the same as the Android app.
struct AppsRow: View {
    @ObservedObject var model: AppModel

    var body: some View {
        Menu {
            Button { model.showHome() } label: { Label("Home", systemImage: "house") }
            ForEach(model.enabled) { t in
                Button { model.open(t) } label: {
                    Label(Logic.switchLine(t, open: model.current), systemImage: t == model.current ? "checkmark" : Theme.symbol(t))
                }
            }
            Button { model.showProfile = true } label: { Label("Account and settings", systemImage: "person.crop.circle") }
        } label: {
            HStack(spacing: 8) {
                Image(systemName: "square.grid.2x2.fill").foregroundColor(Theme.amber)
                Text("Apps").foregroundColor(Theme.paper)
                Image(systemName: "chevron.up").font(.caption2.weight(.bold)).foregroundColor(Theme.mist)
            }
            .font(.footnote.weight(.semibold))
            .frame(maxWidth: .infinity, minHeight: 44)
            .contentShape(Rectangle())
        }
        .menuOrder(.fixed)
        .background(Theme.night)
        .overlay(alignment: .top) { Theme.line.frame(height: 0.5) }
        .dynamicTypeSize(...DynamicTypeSize.xxLarge)
        .accessibilityLabel("Apps. \(model.current.title) is open. Switch app or open settings")
        .accessibilityIdentifier("apps-row")
    }
}

/// The same choices down the left side on a wide screen.
struct Rail: View {
    @ObservedObject var model: AppModel
    var width: CGFloat = 92

    var body: some View {
        VStack(spacing: 12) {
            item(nil)
            ForEach(model.enabled) { item($0) }
            Spacer(minLength: 0)
        }
        .padding(.vertical, 16)
        .frame(width: width)
        .background(Theme.night.ignoresSafeArea())
        .overlay(alignment: .trailing) { Theme.line.frame(width: 0.5).ignoresSafeArea() }
        .dynamicTypeSize(...DynamicTypeSize.xLarge)
    }

    private func item(_ t: Tool?) -> some View {
        let here = t == nil ? model.screen == .home : model.screen == .tool && model.current == t
        let name = t?.title ?? "Home"
        return Button {
            if let t = t { model.open(t) } else { model.showHome() }
        } label: {
            VStack(spacing: 4) {
                Image(systemName: t.map(Theme.symbol) ?? "house").font(.title3).frame(height: 28)
                Text(name).font(.caption2.weight(.medium)).lineLimit(1).minimumScaleFactor(0.8)
            }
            .foregroundColor(here ? Theme.amber : Theme.mist)
            .frame(maxWidth: .infinity, minHeight: 52)
            .contentShape(Rectangle())
        }
        .buttonStyle(PressStyle())
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(name)
        .accessibilityAddTraits(here ? [.isButton, .isSelected] : .isButton)
    }
}

/// Account, privacy, app lock and sign out, from the round button on Home.
struct ProfileSheet: View {
    @ObservedObject var model: AppModel
    /// Closes the sheet, then does the thing (so two screens never open over each other).
    let then: (@escaping () -> Void) -> Void

    var body: some View {
        NavigationStack {
            List {
                Section {
                    row("My account", "person.crop.circle") { model.openAccount() }
                    if AppAuth.status() == "ok" {
                        Toggle(isOn: Binding(get: { model.lockOn }, set: { model.setLock($0) })) { Label("App lock", systemImage: "lock") }
                            .listRowBackground(Theme.surface)
                    }
                }
                let open = model.enabled.filter { model.panes[$0] != nil }
                if !open.isEmpty {
                    Section("If a page looks stuck") {
                        ForEach(open) { t in row("Reload \(t.title)", "arrow.clockwise") { model.reload(t) } }
                    }
                }
                Section("Privacy and help") {
                    row("Privacy policy", "hand.raised") { model.openPage("/trivedi-privacy") }
                    if model.enabled.contains(.ai) { row("Report an AI answer", "exclamationmark.bubble") { model.asking = .report("") } }
                    row("Delete my account", "person.crop.circle.badge.xmark") { model.openPage("/delete-account") }
                }
                Section {
                    Button(role: .destructive) { then { model.asking = .signOut } } label: {
                        Text("Sign out").frame(maxWidth: .infinity, minHeight: 28)
                    }
                    .listRowBackground(Theme.surface)
                } footer: {
                    Text("Trivedi \(WebPane.version)").frame(maxWidth: .infinity)
                }
            }
            .scrollContentBackground(.hidden)
            .background(Theme.night)
            .navigationTitle(model.userName.isEmpty ? "Your account" : model.userName)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { model.showProfile = false } } }
        }
        .tint(Theme.amber)
        .preferredColorScheme(.dark)
    }

    private func row(_ words: String, _ symbol: String, _ run: @escaping () -> Void) -> some View {
        Button { then(run) } label: {
            Label { Text(words).foregroundColor(Theme.paper) } icon: { Image(systemName: symbol).foregroundColor(Theme.mist) }
        }
        .listRowBackground(Theme.surface)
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
    var frame: Logic.Frame?

    var body: some View {
        ZStack(alignment: .top) {
            WebContainer(web: pane.web, tool: pane.tool, frame: frame)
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
    var tool: Tool?
    var frame: Logic.Frame?

    /// Gives the page all the room, also while the window changes. A page that needs a little more room than there is gets it, and is drawn
    /// that much smaller. (Not web.pageZoom: on an iPhone that shrinks the picture but not the page's idea of its width, which leaves empty edges.)
    final class Box: UIView {
        var web: WKWebView?
        var scale: (CGFloat) -> CGFloat = { _ in 1 }
        override func layoutSubviews() {
            super.layoutSubviews()
            guard let web = web, web.superview === self, bounds.width > 0 else { return }
            let k = scale(bounds.width)
            let size = k == 1 ? bounds.size : CGSize(width: (bounds.width / k).rounded(), height: (bounds.height / k).rounded())
            let fit = k == 1 ? CGAffineTransform.identity : CGAffineTransform(scaleX: bounds.width / size.width, y: bounds.height / size.height)
            if web.transform != fit { web.transform = fit }
            if web.bounds.size != size { web.bounds.size = size }
            let middle = CGPoint(x: bounds.midX, y: bounds.midY)
            if web.center != middle { web.center = middle }
        }
    }

    func makeUIView(context: Context) -> Box {
        let box = Box()
        box.backgroundColor = Theme.nightUI
        update(box)
        return box
    }

    func updateUIView(_ box: Box, context: Context) { update(box) }

    private func update(_ box: Box) {
        box.scale = { width in frame.map { Logic.pageScale(tool, page: width, frame: $0) } ?? 1 }
        if web.superview !== box {
            box.subviews.forEach { $0.removeFromSuperview() }
            box.web = web
            web.autoresizingMask = []          // Box lays it out
            box.addSubview(web)
        }
        box.setNeedsLayout()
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
