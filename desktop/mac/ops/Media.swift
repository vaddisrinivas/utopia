// pickImage / pickVideo → { data (base64), mime, name } for the file the person picks in the system open panel; nothing if they cancel. The page keeps it as it keeps a
// phone's pick (packages/native/device.ts). savePhoto { data } → adds the picture to the Photos library (PhotoKit).
import AppKit
import Foundation
import Photos
import UniformTypeIdentifiers

private func chosenFile(_ types: [UTType], limit: Int, what: String) throws -> [String: Any]? {
  let p = NSOpenPanel()
  p.allowedContentTypes = types
  p.allowsMultipleSelection = false
  p.canChooseDirectories = false
  p.message = what
  guard p.runModal() == .OK, let url = p.url else { return nil }
  if ((try? url.resourceValues(forKeys: [.fileSizeKey]).fileSize) ?? 0) > limit { throw Refused(why: "That file is over \(limit >> 20) MB, too big to keep in an app. Choose a smaller one.") }
  return ["data": try Data(contentsOf: url).base64EncodedString(), "mime": UTType(filenameExtension: url.pathExtension)?.preferredMIMEType ?? "application/octet-stream", "name": url.lastPathComponent]
}

enum PickImage: MacOp {
  static let name = "pickImage"
  static let native = false
  static func run(_ a: [String: Any], _ ctx: Ctx) async throws -> Any? { try chosenFile([.image], limit: 100 << 20, what: "Choose a photo") }
}

enum PickVideo: MacOp {
  static let name = "pickVideo"
  static let native = false
  static func run(_ a: [String: Any], _ ctx: Ctx) async throws -> Any? { try chosenFile([.movie], limit: 25 << 20, what: "Choose a video") }
}

enum SavePhoto: MacOp {
  static let name = "savePhoto"
  static let native = false
  static func run(_ a: [String: Any], _ ctx: Ctx) async throws -> Any? {
    guard let b64 = a["data"] as? String, let data = Data(base64Encoded: b64) else { throw Refused(why: "savePhoto needs a picture") }
    let s = await withCheckedContinuation { (k: CheckedContinuation<PHAuthorizationStatus, Never>) in PHPhotoLibrary.requestAuthorization(for: .addOnly) { k.resume(returning: $0) } }
    guard s == .authorized || s == .limited else { throw Refused(why: "Saving to Photos is turned off for Utopia in System Settings") }
    try await PHPhotoLibrary.shared().performChanges { PHAssetCreationRequest.forAsset().addResource(with: .photo, data: data, options: nil) }
    return "saved"
  }
}
