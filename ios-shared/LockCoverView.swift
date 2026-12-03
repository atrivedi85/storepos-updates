import UIKit

/// The dark full-screen cover that hides the page while the app is locked (and in the app-switcher picture).
final class LockCoverView: UIView {
    private let titleLabel = UILabel()
    private let button = UIButton(type: .system)
    var onUnlock: (() -> Void)?

    init(appName: String) {
        super.init(frame: .zero)
        backgroundColor = UIColor(red: 0.12, green: 0.13, blue: 0.20, alpha: 1)
        titleLabel.text = "\(appName) is locked"
        titleLabel.textColor = .white
        titleLabel.font = .boldSystemFont(ofSize: 22)
        titleLabel.textAlignment = .center
        titleLabel.numberOfLines = 0
        var cfg = UIButton.Configuration.filled()
        cfg.title = "Unlock"
        cfg.cornerStyle = .large
        cfg.contentInsets = NSDirectionalEdgeInsets(top: 12, leading: 36, bottom: 12, trailing: 36)
        button.configuration = cfg
        button.addTarget(self, action: #selector(tapped), for: .touchUpInside)
        let stack = UIStackView(arrangedSubviews: [titleLabel, button])
        stack.axis = .vertical
        stack.spacing = 24
        stack.alignment = .center
        stack.translatesAutoresizingMaskIntoConstraints = false
        addSubview(stack)
        NSLayoutConstraint.activate([
            stack.centerXAnchor.constraint(equalTo: centerXAnchor),
            stack.centerYAnchor.constraint(equalTo: centerYAnchor),
            stack.leadingAnchor.constraint(greaterThanOrEqualTo: leadingAnchor, constant: 24),
            stack.trailingAnchor.constraint(lessThanOrEqualTo: trailingAnchor, constant: -24),
        ])
    }

    required init?(coder: NSCoder) { fatalError("not used") }

    /// Only show the Unlock button when the person really has to unlock (not for the plain app-switcher cover).
    func setLocked(_ locked: Bool) {
        titleLabel.isHidden = !locked
        button.isHidden = !locked
    }

    @objc private func tapped() { onUnlock?() }
}
