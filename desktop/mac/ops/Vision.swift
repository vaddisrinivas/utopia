// ocr { data: base64 image } → the text in it, read by Apple Vision (lines top to bottom); thumbnail { data, size } → a small JPEG data URL (ImageIO).
// Both are asked by the page (device.ts), which holds the image; nothing leaves the Mac.
@preconcurrency import Vision
import AppKit
import Foundation
import ImageIO

enum Ocr: MacOp {
  static let name = "ocr"
  static let native = false
  static func run(_ a: [String: Any], _ ctx: Ctx) async throws -> Any? {
    guard let b64 = a["data"] as? String, let data = Data(base64Encoded: b64) else { throw Refused(why: "ocr needs an image") }
    guard let src = CGImageSourceCreateWithData(data as CFData, nil), CGImageSourceGetCount(src) > 0 else { throw Refused(why: "Couldn't read that image") } // Vision takes most of a minute to say so
    return try await withCheckedThrowingContinuation { (k: CheckedContinuation<Any?, Error>) in
      nonisolated(unsafe) var failed: Error?
      let request = VNRecognizeTextRequest { _, e in failed = e } // may be told of a failure that perform throws too: the answer is given once, below
      request.recognitionLevel = .accurate
      request.usesLanguageCorrection = true
      DispatchQueue.global(qos: .userInitiated).async {
        do { try VNImageRequestHandler(data: data).perform([request]) } catch { failed = error }
        if let failed { return k.resume(throwing: failed) }
        k.resume(returning: (request.results ?? []).compactMap { $0.topCandidates(1).first?.string }.joined(separator: "\n"))
      }
    }
  }
}

enum Thumbnail: MacOp {
  static let name = "thumbnail"
  static let native = false
  static func run(_ a: [String: Any], _ ctx: Ctx) async throws -> Any? {
    guard let b64 = a["data"] as? String, let data = Data(base64Encoded: b64), let src = CGImageSourceCreateWithData(data as CFData, nil) else { throw Refused(why: "thumbnail needs an image") }
    let size = min(2048, max(16, (a["size"] as? Double) ?? 256))
    let opts: [CFString: Any] = [kCGImageSourceCreateThumbnailFromImageAlways: true, kCGImageSourceCreateThumbnailWithTransform: true, kCGImageSourceThumbnailMaxPixelSize: size]
    guard let img = CGImageSourceCreateThumbnailAtIndex(src, 0, opts as CFDictionary),
          let jpeg = NSBitmapImageRep(cgImage: img).representation(using: .jpeg, properties: [.compressionFactor: 0.6]) else { throw Refused(why: "Couldn't read that image") }
    return "data:image/jpeg;base64," + jpeg.base64EncodedString()
  }
}
