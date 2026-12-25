import QuickLook
import UIKit

/// A file shown in Quick Look: PDF, Office, iWork, images, text, USDZ. One preview at a time, over whatever is on screen.
final class Preview: NSObject, QLPreviewControllerDataSource {
  private var url: URL?
  private static var current: Preview?

  @MainActor static func show(_ url: URL) throws {
    guard FileManager.default.fileExists(atPath: url.path) else {
      throw NSError(domain: "Utopia", code: 3, userInfo: [NSLocalizedDescriptionKey: "That file isn't there"])
    }
    guard let root = UIApplication.shared.connectedScenes.compactMap({ ($0 as? UIWindowScene)?.keyWindow }).first?.rootViewController else {
      throw NSError(domain: "Utopia", code: 4, userInfo: [NSLocalizedDescriptionKey: "No screen to show it on"])
    }
    var top = root
    while let p = top.presentedViewController { top = p }
    let p = Preview()
    p.url = url
    current = p
    let q = QLPreviewController()
    q.dataSource = p
    top.present(q, animated: true)
  }

  func numberOfPreviewItems(in controller: QLPreviewController) -> Int { url == nil ? 0 : 1 }
  func previewController(_ controller: QLPreviewController, previewItemAt index: Int) -> QLPreviewItem { url! as NSURL }
}
