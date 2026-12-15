// scan → the text of the first QR code or barcode the camera sees, in a small window with the camera's picture; nothing if the window is closed (AVFoundation + Vision).
import AppKit
import AVFoundation
@preconcurrency import Vision

@MainActor
final class Scanning: NSObject, AVCaptureVideoDataOutputSampleBufferDelegate, NSWindowDelegate {
  let session = AVCaptureSession(), panel = NSPanel(contentRect: NSRect(x: 0, y: 0, width: 480, height: 360), styleMask: [.titled, .closable], backing: .buffered, defer: false)
  var done: ((String?) -> Void)?
  func finish(_ s: String?) {
    guard let d = done else { return }
    done = nil
    session.stopRunning()
    panel.delegate = nil
    panel.close()
    d(s)
  }
  func windowWillClose(_ n: Notification) { finish(nil) }
  func start() throws {
    guard let cam = AVCaptureDevice.default(for: .video) else { throw Refused(why: "This Mac has no camera") }
    let input = try AVCaptureDeviceInput(device: cam), out = AVCaptureVideoDataOutput()
    guard session.canAddInput(input), session.canAddOutput(out) else { throw Refused(why: "The camera can't be used right now") }
    session.addInput(input)
    session.addOutput(out)
    out.setSampleBufferDelegate(self, queue: DispatchQueue(label: "utopia.scan"))
    let view = NSView(frame: panel.contentLayoutRect), layer = AVCaptureVideoPreviewLayer(session: session)
    view.wantsLayer = true
    layer.frame = view.bounds
    layer.videoGravity = .resizeAspectFill
    view.layer?.addSublayer(layer)
    panel.contentView = view
    panel.title = "Scan a code"
    panel.isReleasedWhenClosed = false
    panel.delegate = self
    panel.center()
    panel.makeKeyAndOrderFront(nil)
    session.startRunning()
  }
  nonisolated func captureOutput(_ o: AVCaptureOutput, didOutput b: CMSampleBuffer, from c: AVCaptureConnection) {
    let req = VNDetectBarcodesRequest()
    try? VNImageRequestHandler(cmSampleBuffer: b).perform([req])
    if let s = req.results?.compactMap({ $0.payloadStringValue }).first { Task { @MainActor in self.finish(s) } }
  }
}

enum Scan: MacOp {
  static let name = "scan"
  nonisolated(unsafe) static var current: Scanning?
  static func run(_ a: [String: Any], _ ctx: Ctx) async throws -> Any? {
    current?.finish(nil)
    guard await AVCaptureDevice.requestAccess(for: .video) else { throw Refused(why: "The camera is turned off for Utopia in System Settings") }
    let s = Scanning()
    current = s
    return try await withCheckedThrowingContinuation { (k: CheckedContinuation<Any?, Error>) in
      s.done = { k.resume(returning: $0) }
      do { try s.start() } catch { s.done = nil; k.resume(throwing: error) }
    }
  }
}
