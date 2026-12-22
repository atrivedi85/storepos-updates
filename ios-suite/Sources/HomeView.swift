import SwiftUI

/// Home, a calm launcher: the date and a greeting, the three apps as three equal rows, then the shortcuts. An app the login
/// does not have is an empty outline that says so. On a wide screen the apps and the shortcuts sit in two columns.
/// Same order and words as the Android app's Home.java.
struct HomeView: View {
    @ObservedObject var model: AppModel
    @Environment(\.accessibilityReduceMotion) private var still
    @Environment(\.dynamicTypeSize) private var textSize
    @State private var shown = false

    var body: some View {
        GeometryReader { g in
            let wide = g.size.width >= 600
            let shortcuts = Logic.quickActions(model.enabled)
            ScrollView {
                VStack(alignment: .leading, spacing: 28) {
                    header
                    if !model.note.isEmpty {
                        Text(model.note).font(.subheadline).foregroundColor(Theme.paper)
                            .padding(.horizontal, 16).padding(.vertical, 12)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .background(Theme.raised, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                    }
                    if wide && !shortcuts.isEmpty {
                        HStack(alignment: .top, spacing: 24) {
                            apps
                            quick(shortcuts, stacked: true).frame(width: min(320, g.size.width * 0.36))
                        }
                    } else {
                        apps
                        if !shortcuts.isEmpty { quick(shortcuts, stacked: wide || textSize > .xLarge) }
                    }
                }
                .padding(.horizontal, wide ? 32 : 20).padding(.top, wide ? 32 : 16).padding(.bottom, 32)
                .frame(maxWidth: 880)
                .frame(maxWidth: .infinity)
            }
            .refreshable { await model.refreshAccess() }
        }
        .background(Theme.night.ignoresSafeArea())
        .onAppear {
            model.entered = model.entered || still
            shown = true
        }
        .transaction { if model.entered { $0.animation = nil } }
        .task { try? await Task.sleep(nanoseconds: 500_000_000); model.entered = true }
    }

    private var header: some View {
        HStack(alignment: .center, spacing: 12) {
            VStack(alignment: .leading, spacing: 4) {
                Text(Date(), format: .dateTime.weekday(.wide).month(.wide).day()).font(.subheadline).foregroundColor(Theme.mist)
                Text(model.greeting).font(.title.weight(.semibold)).foregroundColor(Theme.paper).accessibilityAddTraits(.isHeader)
                    .fixedSize(horizontal: false, vertical: true)
            }
            Spacer(minLength: 0)
            Button { model.showProfile = true } label: {
                ZStack {
                    Circle().fill(Theme.raised)
                    let letters = Logic.initials(model.userName)
                    if letters.isEmpty { Image(systemName: "person.fill").foregroundColor(Theme.paper) }
                    else { Text(letters).font(.system(size: 14, weight: .semibold)).foregroundColor(Theme.paper) }
                }
                .frame(width: 40, height: 40)
                .frame(width: 48, height: 48)
            }
            .buttonStyle(PressStyle())
            .accessibilityLabel("Account, settings and sign out")
        }
    }

    private var apps: some View {
        VStack(spacing: 12) {
            ForEach(Array(Tool.allCases.enumerated()), id: \.element) { i, t in
                row(t, on: model.enabled.contains(t)).modifier(Rise(shown: shown, order: i, still: still))
            }
        }
    }

    private func quick(_ list: [Quick], stacked: Bool) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("Shortcuts").font(.subheadline.weight(.semibold)).foregroundColor(Theme.mist).padding(.leading, 4)
                .accessibilityAddTraits(.isHeader)
            let layout = stacked || list.count > 2 ? AnyLayout(VStackLayout(spacing: 12)) : AnyLayout(HStackLayout(spacing: 12))
            layout {
                ForEach(list) { q in
                    Button { model.quick(q) } label: {
                        HStack(spacing: 12) {
                            Image(systemName: q.symbol).font(.body.weight(.medium)).foregroundColor(Theme.amber).accessibilityHidden(true)
                            Text(q.title).font(.subheadline.weight(.semibold)).foregroundColor(Theme.paper)
                                .multilineTextAlignment(.leading)
                            Spacer(minLength: 0)
                        }
                        .padding(.horizontal, 16).padding(.vertical, 12)
                        .frame(maxWidth: .infinity, minHeight: 56, maxHeight: .infinity)
                        .background(Theme.surface, in: RoundedRectangle(cornerRadius: 20, style: .continuous))
                    }
                    .buttonStyle(PressStyle())
                    .accessibilityIdentifier("quick-\(q.rawValue)")
                }
            }
            .fixedSize(horizontal: false, vertical: true)
        }
        .modifier(Rise(shown: shown, order: 3, still: still))
    }

    private var macColor: Color {
        model.gauge.hasSuffix("Ready") ? Color(red: 0.35, green: 0.75, blue: 0.54) : model.gauge.hasSuffix("Off") ? Theme.mist : Theme.amber
    }

    private func row(_ t: Tool, on: Bool) -> some View {
        let mac = on && t == .ai && !model.gauge.isEmpty
        return Button { model.open(t) } label: {
            HStack(spacing: 16) {
                Image(Theme.picture(t)).resizable().frame(width: 48, height: 48)
                    .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
                    .saturation(on ? 1 : 0).opacity(on ? 1 : 0.4)
                    .accessibilityHidden(true)
                VStack(alignment: .leading, spacing: 4) {
                    Text(t.title).font(.headline).foregroundColor(on ? Theme.paper : Theme.mist)
                    Text(Logic.cardLine(t, on: on)).font(.subheadline).foregroundColor(Theme.mist)
                    if mac {
                        HStack(spacing: 8) {
                            Circle().fill(macColor).frame(width: 8, height: 8)
                            Text(model.gauge).font(.caption).foregroundColor(Theme.paper)
                        }
                        .padding(.top, 4)
                    }
                }
                .multilineTextAlignment(.leading)
                .fixedSize(horizontal: false, vertical: true)
                Spacer(minLength: 0)
                if on { Image(systemName: "chevron.right").font(.footnote.weight(.semibold)).foregroundColor(Theme.mist.opacity(0.7)).accessibilityHidden(true) }
            }
            .padding(.leading, 16).padding(.trailing, 14).padding(.vertical, 16)
            .frame(maxWidth: .infinity, minHeight: 88, alignment: .leading)
            .background(on ? Theme.surface : Color.clear, in: RoundedRectangle(cornerRadius: 20, style: .continuous))
            .overlay { if !on { RoundedRectangle(cornerRadius: 20, style: .continuous).strokeBorder(Theme.line, lineWidth: 1) } }
            .contentShape(Rectangle())
        }
        .buttonStyle(PressStyle())
        .disabled(!on)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(t.title). \(Logic.cardLine(t, on: on))" + (mac ? ". \(model.gauge)" : ""))
        .accessibilityAddTraits(on ? .isButton : [])
        .accessibilityIdentifier("card-\(t.rawValue)")
    }
}

/// Rows come up once, one after another.
struct Rise: ViewModifier {
    let shown: Bool
    let order: Int
    let still: Bool
    func body(content: Content) -> some View {
        content.opacity(shown ? 1 : 0).offset(y: shown ? 0 : 8)
            .animation(still ? nil : .easeOut(duration: 0.2).delay(Double(order) * 0.04), value: shown)
    }
}
