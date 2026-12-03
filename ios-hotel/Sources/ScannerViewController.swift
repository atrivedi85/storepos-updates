import UIKit
import AVFoundation
import VisionKit

/// Reads the PDF417 barcode on the back of a US / Canadian driver license.
/// Uses VisionKit's DataScannerViewController when this iPhone supports it, otherwise plain AVFoundation.
final class ScannerViewController: UIViewController, AVCaptureMetadataOutputObjectsDelegate, DataScannerViewControllerDelegate {
    /// (barcode text, error). On success error is ""; if cancelled: ("", "Cancelled").
    var onResult: ((String, String) -> Void)?
    private var finished = false
    private var dataScanner: DataScannerViewController?
    private var session: AVCaptureSession?
    private var previewLayer: AVCaptureVideoPreviewLayer?

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .black

        let hint = UILabel()
        hint.text = "Point the camera at the large barcode on the back of the ID"
        hint.textColor = .white
        hint.numberOfLines = 0
        hint.textAlignment = .center
        hint.font = .systemFont(ofSize: 16, weight: .medium)
        hint.backgroundColor = UIColor.black.withAlphaComponent(0.55)
        hint.translatesAutoresizingMaskIntoConstraints = false

        var cfg = UIButton.Configuration.filled()
        cfg.title = "Cancel"
        cfg.cornerStyle = .capsule
        let cancel = UIButton(configuration: cfg)
        cancel.addTarget(self, action: #selector(cancelTapped), for: .touchUpInside)
        cancel.translatesAutoresizingMaskIntoConstraints = false

        view.addSubview(hint)
        view.addSubview(cancel)
        let g = view.safeAreaLayoutGuide
        NSLayoutConstraint.activate([
            hint.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            hint.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            hint.bottomAnchor.constraint(equalTo: view.bottomAnchor),
            cancel.leadingAnchor.constraint(equalTo: g.leadingAnchor, constant: 16),
            cancel.topAnchor.constraint(equalTo: g.topAnchor, constant: 12),
        ])

        switch AVCaptureDevice.authorizationStatus(for: .video) {
        case .authorized: startScanning()
        case .notDetermined:
            AVCaptureDevice.requestAccess(for: .video) { granted in
                DispatchQueue.main.async { if granted { self.startScanning() } else { self.finish(text: "", error: Self.noCameraMessage) } }
            }
        default: finish(text: "", error: Self.noCameraMessage)
        }
    }

    private static let noCameraMessage = "Camera access is off. Turn it on for Hotel Desk in the iPhone's Settings."

    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        previewLayer?.frame = view.bounds
    }

    override func viewWillDisappear(_ animated: Bool) {
        super.viewWillDisappear(animated)
        stopCamera()
    }

    @objc private func cancelTapped() { finish(text: "", error: "Cancelled") }

    private func startScanning() {
        if DataScannerViewController.isSupported && DataScannerViewController.isAvailable {
            let ds = DataScannerViewController(
                recognizedDataTypes: [.barcode(symbologies: [.pdf417])],
                qualityLevel: .accurate,
                recognizesMultipleItems: false,
                isHighFrameRateTrackingEnabled: false,
                isPinchToZoomEnabled: true,
                isGuidanceEnabled: false,
                isHighlightingEnabled: true)
            ds.delegate = self
            addChild(ds)
            ds.view.frame = view.bounds
            ds.view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
            view.insertSubview(ds.view, at: 0)
            ds.didMove(toParent: self)
            do {
                try ds.startScanning()
                dataScanner = ds
                return
            } catch {
                ds.willMove(toParent: nil)
                ds.view.removeFromSuperview()
                ds.removeFromParent()
            }
        }
        startAVFoundation()
    }

    private func startAVFoundation() {
        let s = AVCaptureSession()
        guard let dev = AVCaptureDevice.default(for: .video),
              let input = try? AVCaptureDeviceInput(device: dev), s.canAddInput(input) else {
            finish(text: "", error: "This device has no camera that can scan.")
            return
        }
        s.addInput(input)
        let out = AVCaptureMetadataOutput()
        guard s.canAddOutput(out) else { finish(text: "", error: "The scanner could not start."); return }
        s.addOutput(out)
        out.setMetadataObjectsDelegate(self, queue: .main)
        out.metadataObjectTypes = [.pdf417]
        let layer = AVCaptureVideoPreviewLayer(session: s)
        layer.videoGravity = .resizeAspectFill
        layer.frame = view.bounds
        view.layer.insertSublayer(layer, at: 0)
        previewLayer = layer
        session = s
        DispatchQueue.global(qos: .userInitiated).async { s.startRunning() }
    }

    private func stopCamera() {
        dataScanner?.stopScanning()
        if let s = session, s.isRunning { DispatchQueue.global(qos: .userInitiated).async { s.stopRunning() } }
    }

    func metadataOutput(_ output: AVCaptureMetadataOutput, didOutput metadataObjects: [AVMetadataObject], from connection: AVCaptureConnection) {
        for o in metadataObjects {
            if let c = o as? AVMetadataMachineReadableCodeObject, let s = c.stringValue, !s.isEmpty {
                finish(text: s, error: "")
                return
            }
        }
    }

    func dataScanner(_ dataScanner: DataScannerViewController, didAdd addedItems: [RecognizedItem], allItems: [RecognizedItem]) {
        take(addedItems)
    }

    func dataScanner(_ dataScanner: DataScannerViewController, didTapOn item: RecognizedItem) {
        take([item])
    }

    private func take(_ items: [RecognizedItem]) {
        for item in items {
            if case .barcode(let b) = item, let s = b.payloadStringValue, !s.isEmpty {
                finish(text: s, error: "")
                return
            }
        }
    }

    private func finish(text: String, error: String) {
        guard !finished else { return }
        finished = true
        stopCamera()
        let cb = onResult
        dismiss(animated: true) { cb?(text, error) }
    }
}
