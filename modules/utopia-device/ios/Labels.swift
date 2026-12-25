import Foundation
import Vision

/// What a picture looks like to Apple Vision, on the device: at most 12 names it is over 30% sure of.
enum Labels {
  static func of(_ url: URL) throws -> [[String: Any]] {
    let request = VNClassifyImageRequest()
    try VNImageRequestHandler(url: url).perform([request])
    return (request.results ?? []).filter { $0.confidence > 0.3 }.prefix(12).map { ["label": $0.identifier.replacingOccurrences(of: "_", with: " "), "confidence": Double($0.confidence)] }
  }
}
