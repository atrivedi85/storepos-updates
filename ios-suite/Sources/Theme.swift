import SwiftUI
import UIKit

/// The look, the same as the Android app (android-suite/README.md, DESIGN): dark only, one amber accent kept for
/// the main button and the open tab, each app tinted with its own colour, the system font, an 8pt grid.
enum Theme {
    static let nightUI = UIColor(rgb: 0x0F1522)
    static let surfaceUI = UIColor(rgb: 0x182032)
    static let amberUI = UIColor(rgb: 0xF4B942)
    static let night = Color(uiColor: nightUI)
    static let surface = Color(uiColor: surfaceUI)
    static let raised = Color(uiColor: UIColor(rgb: 0x232E46))
    static let paper = Color(uiColor: UIColor(rgb: 0xF1F4F9))
    static let mist = Color(uiColor: UIColor(rgb: 0x9EABC2))
    static let heroLine = Color(uiColor: UIColor(rgb: 0xC9D3E5))
    static let amber = Color(uiColor: amberUI)
    static let onAmber = Color(uiColor: UIColor(rgb: 0x231800))
    static let line = Color(uiColor: UIColor(rgb: 0x2E3A54))

    static func tint(_ t: Tool) -> UInt32 { t == .ledger ? 0x2F9C78 : t == .pdf ? 0x7A62F5 : 0x4573E8 }

    /// The app's own colour, quietly, over the card colour.
    static func card(_ t: Tool, _ amount: CGFloat) -> Color {
        let o = UIColor(rgb: tint(t)), u = surfaceUI
        var (r1, g1, b1, a1, r2, g2, b2, a2) = (CGFloat(0), CGFloat(0), CGFloat(0), CGFloat(0), CGFloat(0), CGFloat(0), CGFloat(0), CGFloat(0))
        o.getRed(&r1, green: &g1, blue: &b1, alpha: &a1)
        u.getRed(&r2, green: &g2, blue: &b2, alpha: &a2)
        return Color(.sRGB, red: Double(r1 * amount + r2 * (1 - amount)), green: Double(g1 * amount + g2 * (1 - amount)), blue: Double(b1 * amount + b2 * (1 - amount)), opacity: 1)
    }

    static func picture(_ t: Tool) -> String { t == .ledger ? "AppLedger" : t == .pdf ? "AppPdf" : "AppAI" }
    static func mark(_ t: Tool) -> String { t == .ledger ? "TabLedger" : t == .pdf ? "TabPdf" : "TabAI" }
}

extension UIColor {
    convenience init(rgb: UInt32) {
        self.init(red: CGFloat((rgb >> 16) & 255) / 255, green: CGFloat((rgb >> 8) & 255) / 255, blue: CGFloat(rgb & 255) / 255, alpha: 1)
    }
}

/// Shrinks a little while pressed; with Reduce Motion it dims instead.
struct PressStyle: ButtonStyle {
    @Environment(\.accessibilityReduceMotion) private var still
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .scaleEffect(configuration.isPressed && !still ? 0.97 : 1)
            .opacity(configuration.isPressed ? 0.85 : 1)
            .animation(still ? nil : .easeOut(duration: 0.12), value: configuration.isPressed)
    }
}

/// The main button: amber, only one on a screen.
struct MainButtonLabel: View {
    let words: String
    var wide = false
    var body: some View {
        Text(words)
            .font(.subheadline.weight(.semibold))
            .multilineTextAlignment(.center)
            .foregroundColor(Theme.onAmber)
            .padding(.horizontal, 24)
            .padding(.vertical, 12)
            .frame(maxWidth: wide ? .infinity : nil, minHeight: 48)
            .background(Theme.amber, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
    }
}
