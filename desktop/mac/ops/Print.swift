// print → the system print panel for the app's page (shim.js sends window.print() here: WKWebView has none); pdf { html, title? } → a PDF saved where the person chooses.
import AppKit
import Foundation
import UniformTypeIdentifiers
import WebKit

enum Print: MacOp {
  static let name = "print"
  static let native = false
  static func run(_ a: [String: Any], _ ctx: Ctx) async throws -> Any? {
    guard let web = ctx.web, let window = web.window else { throw Refused(why: "Nothing to print") }
    let op = web.printOperation(with: .shared)
    op.view?.frame = web.bounds // without a frame WebKit prints blank pages
    op.runModal(for: window, delegate: nil, didRun: nil, contextInfo: nil)
    return true
  }
}

/// Waits for a page to finish loading.
final class Loaded: NSObject, WKNavigationDelegate {
  var done: ((Error?) -> Void)?
  func webView(_ w: WKWebView, didFinish n: WKNavigation!) { let d = done; done = nil; d?(nil) }
  func webView(_ w: WKWebView, didFail n: WKNavigation!, withError e: Error) { let d = done; done = nil; d?(e) }
}

enum Pdf: MacOp {
  static let name = "pdf"
  static let native = false
  static func run(_ a: [String: Any], _ ctx: Ctx) async throws -> Any? {
    let html: String = try need(a, "html", name)
    let web = WKWebView(frame: NSRect(x: 0, y: 0, width: 612, height: 792)), load = Loaded()
    web.navigationDelegate = load
    try await withCheckedThrowingContinuation { (k: CheckedContinuation<Void, Error>) in
      load.done = { $0 == nil ? k.resume() : k.resume(throwing: $0!) }
      web.loadHTMLString(html, baseURL: nil)
    }
    let pdf = try await web.pdf(configuration: WKPDFConfiguration())
    let p = NSSavePanel()
    p.allowedContentTypes = [.pdf]
    p.nameFieldStringValue = ((a["title"] as? String).flatMap { $0.isEmpty ? nil : $0 } ?? "Utopia") + ".pdf"
    guard p.runModal() == .OK, let url = p.url else { return nil }
    try pdf.write(to: url)
    return url.path
  }
}
