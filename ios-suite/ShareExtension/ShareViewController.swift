import UIKit
import UniformTypeIdentifiers

/// "Share" from another app: keeps the words and files for Trivedi, which puts them in a TrivediAI chat (or PdfStudio,
/// for one PDF or picture) the next time it is in front. An extension may not open its app, so it says so instead.
final class ShareViewController: UIViewController {
    private let words = UILabel()
    private let button = UIButton(type: .system)
    private let spinner = UIActivityIndicatorView(style: .medium)
    private var done = false

    override func viewDidLoad() {
        super.viewDidLoad()
        overrideUserInterfaceStyle = .dark
        view.backgroundColor = UIColor(red: 0x10 / 255.0, green: 0x12 / 255.0, blue: 0x17 / 255.0, alpha: 1)
        let title = UILabel()
        title.text = "Trivedi"
        title.font = .preferredFont(forTextStyle: .title2)
        words.text = "Getting it ready…"
        words.font = .preferredFont(forTextStyle: .body)
        words.numberOfLines = 0
        for l in [title, words] { l.textColor = .white; l.textAlignment = .center; l.adjustsFontForContentSizeCategory = true }
        button.setTitle("Cancel", for: .normal)
        button.titleLabel?.font = .preferredFont(forTextStyle: .headline)
        button.tintColor = UIColor(red: 0xF2 / 255.0, green: 0xB8 / 255.0, blue: 0x4B / 255.0, alpha: 1)
        button.addTarget(self, action: #selector(close), for: .touchUpInside)
        button.heightAnchor.constraint(greaterThanOrEqualToConstant: 44).isActive = true
        spinner.startAnimating()
        let stack = UIStackView(arrangedSubviews: [title, spinner, words, button])
        stack.axis = .vertical
        stack.spacing = 20
        stack.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(stack)
        NSLayoutConstraint.activate([
            stack.centerYAnchor.constraint(equalTo: view.centerYAnchor),
            stack.leadingAnchor.constraint(equalTo: view.layoutMarginsGuide.leadingAnchor, constant: 16),
            stack.trailingAnchor.constraint(equalTo: view.layoutMarginsGuide.trailingAnchor, constant: -16),
        ])
        Task { await gather() }
    }

    @objc private func close() {
        if done { extensionContext?.completeRequest(returningItems: nil) }
        else { extensionContext?.cancelRequest(withError: NSError(domain: "com.trivedipos.suite.share", code: 0)) }
    }

    @MainActor
    private func gather() async {
        let providers = (extensionContext?.inputItems as? [NSExtensionItem] ?? []).flatMap { $0.attachments ?? [] }
        var texts: [String] = []
        var files: [(name: String, data: Data)] = []
        var total = 0
        var tooBig = false
        for p in providers {
            // a web address or words; a file address is a file and is handled below
            if !p.hasItemConformingToTypeIdentifier(UTType.fileURL.identifier), p.hasItemConformingToTypeIdentifier(UTType.url.identifier),
               let u = try? await p.loadItem(forTypeIdentifier: UTType.url.identifier) as? URL, !u.isFileURL {
                texts.append(u.absoluteString)
                continue
            }
            if p.registeredTypeIdentifiers.allSatisfy({ UTType($0)?.conforms(to: .plainText) == true }), p.suggestedName == nil,
               let t = try? await p.loadItem(forTypeIdentifier: UTType.plainText.identifier) as? String {
                texts.append(t)
                continue
            }
            guard files.count < ShareInbox.maxFiles, let f = await file(p) else { continue }
            total += f.data.count
            if total > ShareInbox.maxBytes { tooBig = true; break }
            files.append(f)
        }
        spinner.stopAnimating()
        let text = texts.joined(separator: "\n")
        if tooBig { words.text = "That is too big to send here (25 MB at most)." }
        else if let box = ShareInbox.shared, box.put(text: text, files: files) {
            done = true
            words.text = "Ready. Now open Trivedi: it will be waiting there."
            button.setTitle("Done", for: .normal)
        } else { words.text = "Trivedi could not take that." }
        UIAccessibility.post(notification: .announcement, argument: words.text)
    }

    private func file(_ p: NSItemProvider) async -> (name: String, data: Data)? {
        guard let type = p.registeredTypeIdentifiers.first(where: { UTType($0)?.conforms(to: .data) == true })
                ?? p.registeredTypeIdentifiers.first else { return nil }
        let suggested = p.suggestedName
        return await withCheckedContinuation { c in
            _ = p.loadFileRepresentation(forTypeIdentifier: type) { url, _ in
                guard let url = url, let size = try? url.resourceValues(forKeys: [.fileSizeKey]).fileSize else { c.resume(returning: nil); return }
                // a file over the limit is not read: it is reported as too big by its size alone
                if size > ShareInbox.maxBytes { c.resume(returning: (url.lastPathComponent, Data(count: ShareInbox.maxBytes + 1))); return }
                guard let data = try? Data(contentsOf: url) else { c.resume(returning: nil); return }
                var name = url.lastPathComponent
                if (name as NSString).pathExtension.isEmpty, let e = UTType(type)?.preferredFilenameExtension { name += "." + e }
                if name.hasPrefix(".") { name = (suggested ?? "file") + name }
                c.resume(returning: (name, data))
            }
        }
    }
}
