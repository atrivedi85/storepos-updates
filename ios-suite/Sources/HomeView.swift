import SwiftUI

/// Home: the greeting, a round button for the account, and the three apps as one calm list, each with equal weight.
/// An app the login does not have stays in the list, greyed, and says so.
struct HomeView: View {
    @ObservedObject var model: AppModel
    @Environment(\.accessibilityReduceMotion) private var still
    @State private var shown = false

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 32) {
                header
                if !model.note.isEmpty {
                    Text(model.note).font(.subheadline).foregroundColor(Theme.paper)
                        .padding(16)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .background(Theme.surface, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
                }
                VStack(spacing: 0) {
                    ForEach(Array(Tool.allCases.enumerated()), id: \.element) { i, t in
                        if i > 0 { Theme.line.frame(height: 0.5).padding(.leading, 76) }
                        row(t, on: model.enabled.contains(t))
                            .opacity(shown ? 1 : 0)
                            .offset(y: shown ? 0 : 10)
                            .animation(still ? nil : .easeOut(duration: 0.28).delay(Double(i) * 0.05), value: shown)
                    }
                }
                .background(Theme.surface, in: RoundedRectangle(cornerRadius: 24, style: .continuous))   // 24 = 10 + 14
            }
            .padding(.horizontal, 20).padding(.top, 24).padding(.bottom, 24)
            .frame(maxWidth: 600)
            .frame(maxWidth: .infinity)
        }
        .refreshable { await model.refreshAccess() }
        .background(Theme.night.ignoresSafeArea())
        .onAppear {
            model.entered = model.entered || still
            shown = true
        }
        .transaction { if model.entered { $0.animation = nil } }
        .task { try? await Task.sleep(nanoseconds: 500_000_000); model.entered = true }
    }

    private var header: some View {
        HStack(alignment: .top, spacing: 12) {
            VStack(alignment: .leading, spacing: 4) {
                Text(model.greeting).font(.title.weight(.bold)).foregroundColor(Theme.paper).accessibilityAddTraits(.isHeader)
                Text("Your apps, one sign-in").font(.subheadline).foregroundColor(Theme.mist)
            }
            Spacer(minLength: 0)
            Button { model.showProfile = true } label: {
                ZStack {
                    Circle().fill(Theme.surface)
                    if let c = model.userName.first { Text(String(c).uppercased()).font(.system(size: 17, weight: .semibold)).foregroundColor(Theme.paper) }
                    else { Image(systemName: "person.fill").foregroundColor(Theme.paper) }
                }
                .frame(width: 40, height: 40)
                .frame(width: 44, height: 44)
            }
            .buttonStyle(PressStyle())
            .accessibilityLabel("Your account, privacy and sign out")
        }
    }

    private func row(_ t: Tool, on: Bool) -> some View {
        Button { model.open(t) } label: {
            HStack(spacing: 14) {
                Image(Theme.picture(t)).resizable().frame(width: 48, height: 48)
                    .clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
                    .saturation(on ? 1 : 0).opacity(on ? 1 : 0.4)
                    .accessibilityHidden(true)
                VStack(alignment: .leading, spacing: 3) {
                    Text(t.title).font(.headline).foregroundColor(on ? Theme.paper : Theme.mist)
                    Text(Logic.cardLine(t, on: on)).font(.subheadline).foregroundColor(Theme.mist)
                    if on && t == .ai && !model.gauge.isEmpty { Text(model.gauge).font(.footnote).foregroundColor(Theme.mist) }
                }
                .multilineTextAlignment(.leading)
                .fixedSize(horizontal: false, vertical: true)
                Spacer(minLength: 0)
                if on { Image(systemName: "chevron.right").font(.footnote.weight(.semibold)).foregroundColor(Theme.mist.opacity(0.7)).accessibilityHidden(true) }
            }
            .padding(14)
            .padding(.vertical, 4)
            .frame(maxWidth: .infinity, minHeight: 84, alignment: .leading)
            .contentShape(Rectangle())
        }
        .buttonStyle(RowStyle())
        .disabled(!on)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(t.title). \(Logic.cardLine(t, on: on))" + (on && t == .ai && !model.gauge.isEmpty ? ". \(model.gauge)" : ""))
        .accessibilityAddTraits(on ? .isButton : [])
        .accessibilityIdentifier("card-\(t.rawValue)")
    }
}
