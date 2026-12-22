import SwiftUI

/// Home, laid out like the Android app's: the app used last is large with the one amber button, the other two sit
/// under it (beside it on a wide screen). An app the login does not have is an empty outline that says so.
struct HomeView: View {
    @ObservedObject var model: AppModel
    @Environment(\.accessibilityReduceMotion) private var still
    @Environment(\.dynamicTypeSize) private var type
    @State private var shown = false

    var body: some View {
        GeometryReader { geo in
            let wide = geo.size.width >= 600
            ScrollView {
                VStack(alignment: .leading, spacing: 24) {
                    header
                    if !model.note.isEmpty {
                        Text(model.note).font(.subheadline).foregroundColor(Theme.paper)
                            .padding(.horizontal, 16).padding(.vertical, 12)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .background(Theme.raised, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                    }
                    cards(wide: wide)
                    links
                }
                .padding(.horizontal, 20).padding(.top, 16).padding(.bottom, 24)
                .frame(maxWidth: 880)
                .frame(maxWidth: .infinity)
            }
            .refreshable { await model.refreshAccess() }
        }
        .background(Theme.night.ignoresSafeArea())
        .onAppear {
            if model.entered || still { shown = true; return }
            model.entered = true
            shown = true
        }
    }

    private var header: some View {
        HStack(alignment: .center, spacing: 8) {
            VStack(alignment: .leading, spacing: 4) {
                Text(model.greeting).font(.title.weight(.bold)).foregroundColor(Theme.paper).accessibilityAddTraits(.isHeader)
                Text("Your apps, one sign-in").font(.subheadline).foregroundColor(Theme.mist)
            }
            Spacer(minLength: 0)
            MoreMenu(model: model)
        }
    }

    @ViewBuilder private func cards(wide: Bool) -> some View {
        let big = Logic.featured(model.enabled, last: model.last)
        let rest = Tool.allCases.filter { $0 != big }
        let layout = wide && big != nil ? AnyLayout(HStackLayout(alignment: .top, spacing: 16)) : AnyLayout(VStackLayout(spacing: 12))
        layout {
            if let big = big { entrance(hero(big), 0) }
            VStack(spacing: 12) {
                ForEach(Array(rest.enumerated()), id: \.element) { i, t in
                    entrance(row(t, on: model.enabled.contains(t)), i + (big == nil ? 0 : 1))
                }
            }
        }
    }

    /// The one entrance: the cards come up one after another, once per start.
    private func entrance<V: View>(_ v: V, _ order: Int) -> some View {
        v.opacity(shown ? 1 : 0)
            .offset(y: shown ? 0 : 14)
            .animation(still ? nil : .easeOut(duration: 0.24).delay(Double(order) * 0.07), value: shown)
    }

    private func hero(_ t: Tool) -> some View {
        Button { model.open(t) } label: {
            VStack(alignment: .leading, spacing: 0) {
                Image(Theme.picture(t)).resizable().frame(width: 64, height: 64)
                    .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
                    .accessibilityHidden(true)
                Text(t.title).font(.title.weight(.bold)).foregroundColor(Theme.paper).padding(.top, 16)
                Text(t.line).font(.subheadline).foregroundColor(Theme.heroLine).padding(.top, 4)
                if t == .ai && !model.gauge.isEmpty { gauge.padding(.top, 8) }
                MainButtonLabel(words: "Open \(t.title)", wide: true).padding(.top, 20)
            }
            .multilineTextAlignment(.leading)
            .padding(18)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(Theme.card(t, 0.24), in: RoundedRectangle(cornerRadius: 30, style: .continuous))   // 30 = 12 + 18
        }
        .buttonStyle(PressStyle())
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Open \(t.title). \(t.line)" + (t == .ai && !model.gauge.isEmpty ? ". \(model.gauge)" : ""))
        .accessibilityAddTraits(.isButton)
        .accessibilityIdentifier("card-\(t.rawValue)")
    }

    private var gauge: some View {
        Text(model.gauge).font(.caption.weight(.semibold)).foregroundColor(Theme.mist)
    }

    private func row(_ t: Tool, on: Bool) -> some View {
        Button { model.open(t) } label: {
            HStack(spacing: 14) {
                Image(Theme.picture(t)).resizable().frame(width: 48, height: 48)
                    .clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
                    .saturation(on ? 1 : 0).opacity(on ? 1 : 0.45)
                    .accessibilityHidden(true)
                VStack(alignment: .leading, spacing: 4) {
                    Text(t.title).font(.title3.weight(.semibold)).foregroundColor(on ? Theme.paper : Theme.mist)
                    Text(Logic.cardLine(t, on: on)).font(.subheadline).foregroundColor(Theme.mist)
                    if on && t == .ai && !model.gauge.isEmpty { gauge }
                }
                .multilineTextAlignment(.leading)
                Spacer(minLength: 0)
            }
            .padding(14)
            .frame(maxWidth: .infinity, minHeight: 80, alignment: .leading)
            .background {
                let shape = RoundedRectangle(cornerRadius: 24, style: .continuous)   // 24 = 10 + 14
                if on { shape.fill(Theme.card(t, 0.12)) } else { shape.strokeBorder(Theme.line, lineWidth: 1) }
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(PressStyle())
        .disabled(!on)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(t.title). \(Logic.cardLine(t, on: on))")
        .accessibilityAddTraits(on ? .isButton : [])
        .accessibilityIdentifier("card-\(t.rawValue)")
    }

    private var links: some View {
        let layout = type > .xLarge ? AnyLayout(VStackLayout(spacing: 0)) : AnyLayout(HStackLayout(spacing: 0))
        return layout {
            link("My account") { model.openAccount() }
            link("Privacy and delete account") { model.asking = .privacy }
            link("Sign out") { model.asking = .signOut }
        }
        .frame(maxWidth: .infinity)
    }

    private func link(_ words: String, _ run: @escaping () -> Void) -> some View {
        Button(action: run) {
            Text(words).font(.footnote.weight(.semibold)).foregroundColor(Theme.mist)
                .multilineTextAlignment(.center)
                .padding(.horizontal, 10)
                .frame(minWidth: 44, minHeight: 44)
                .contentShape(Rectangle())
        }
        .buttonStyle(PressStyle())
    }
}
