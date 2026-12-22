import SwiftUI
import UIKit

/// The look, the same as the Android app (android-suite/README.md, DESIGN): dark only, one amber accent kept for
/// the main button and the open tab, each app tinted with its own colour, the system font, an 8pt grid.
enum Theme {
    static let nightUI = UIColor(rgb: 0x101217)
    static let surfaceUI = UIColor(rgb: 0x191C23)
    static let amberUI = UIColor(rgb: 0xF2B84B)
    static let night = Color(uiColor: nightUI)
    static let surface = Color(uiColor: surfaceUI)
    static let raised = Color(uiColor: UIColor(rgb: 0x232833))
    static let paper = Color(uiColor: UIColor(rgb: 0xECEEF3))
    static let mist = Color(uiColor: UIColor(rgb: 0x99A1B0))
    static let amber = Color(uiColor: amberUI)
    static let onAmber = Color(uiColor: UIColor(rgb: 0x231800))
    static let mistUI = UIColor(rgb: 0x99A1B0)
    static let lineUI = UIColor(rgb: 0x333845)
    static let line = Color(uiColor: lineUI)

    static func picture(_ t: Tool) -> String { t == .ledger ? "AppLedger" : t == .pdf ? "AppPdf" : "AppAI" }
    static func symbol(_ t: Tool) -> String { t == .ledger ? "book.closed" : t == .pdf ? "doc.text" : "sparkles" }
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
