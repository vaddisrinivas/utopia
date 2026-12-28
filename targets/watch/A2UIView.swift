import SwiftUI

/// The A2UI subset a wrist draws (ADR 0074): Text, Button, CheckBox, List, Row/Column, Image, Divider, number/progress. Anything else is a plain
/// row that says so, never a dead screen. The tree comes from the runtime (Runtime.swift); a tap goes back to it by id.
struct WNodeView: View {
  let n: WNode
  @ObservedObject var rt: WatchRuntime

  /// The icons of the apps a watch carries; any other shows its words.
  private static let symbols = ["skip-next": "forward.end.fill", "delete": "trash", "share-variant-outline": "square.and.arrow.up"]

  var body: some View {
    switch n.t {
    case "col": VStack(alignment: .leading, spacing: 4) { kids }
    case "row": HStack(alignment: .center, spacing: 6) {
      ForEach(Array((n.kids ?? []).enumerated()), id: \.offset) { _, k in WNodeView(n: k, rt: rt).fixedSize(horizontal: k.t == "button" && (k.icon != nil || (k.label ?? "").count < 4), vertical: false) } // "+1" keeps its width: squeezed, it is only "…"
    }
    case "text":
      Text(n.text ?? "").font(n.style == "title" ? .headline : n.style == "caption" ? .caption2 : .footnote).foregroundStyle(n.style == "caption" ? .secondary : .primary).frame(maxWidth: .infinity, alignment: .leading)
    case "button":
      Button { if let e = n.ev { rt.tap(e) } } label: { if let i = n.icon.flatMap({ Self.symbols[$0] }) { Image(systemName: i) } else { Text(n.label ?? "").lineLimit(1) } }.buttonStyle(.bordered).disabled(n.ev == nil).accessibilityLabel(n.label ?? "")
    case "check":
      Button { if let e = n.ev { rt.tap(e) } else if let w = n.w { rt.toggle(w, !(n.on ?? false)) } } label: {
        HStack { Image(systemName: n.on == true ? "checkmark.circle.fill" : "circle"); Text(n.label ?? "").frame(maxWidth: .infinity, alignment: .leading) }
      }.accessibilityLabel(n.label ?? "").accessibilityValue(n.on == true ? "checked" : "unchecked")
    case "list":
      VStack(alignment: .leading, spacing: 8) {
        ForEach(Array((n.rows ?? []).enumerated()), id: \.offset) { _, r in
          HStack(alignment: .top, spacing: 6) {
            WNodeView(n: r.node, rt: rt)
            ForEach(r.acts, id: \.ev) { a in Button(a.label) { rt.tap(a.ev) }.buttonStyle(.bordered).fixedSize() }
          }
          Divider()
        }
      }
    case "image":
      if let u = n.url, let url = URL(string: u), u.hasPrefix("https://") { AsyncImage(url: url) { $0.resizable().scaledToFit() } placeholder: { ProgressView() }.frame(maxHeight: 60) }
      else { Image(systemName: "photo").accessibilityLabel(n.alt ?? "") }
    case "divider": Divider()
    case "num":
      if let v = n.n, let m = n.max { VStack(alignment: .leading, spacing: 2) { if let l = n.label, !l.isEmpty { Text(l).font(.caption2).foregroundStyle(.secondary) }; ProgressView(value: min(max(v, 0), m), total: m) } }
      else { VStack(alignment: .leading, spacing: 0) { Text(n.label ?? "").font(.caption2).foregroundStyle(.secondary); Text(n.value ?? "").font(.title3.bold()) }.frame(maxWidth: .infinity, alignment: .leading) }
    default:
      Label(n.text ?? "Open on your iPhone", systemImage: "iphone").font(.footnote).foregroundStyle(.secondary).frame(maxWidth: .infinity, alignment: .leading)
    }
  }

  private var kids: some View { ForEach(Array((n.kids ?? []).enumerated()), id: \.offset) { _, k in WNodeView(n: k, rt: rt) } }
}

/// An app, open on the watch: its screen from the runtime, back through the app's own stack.
struct AppScreen: View {
  @ObservedObject var rt = WatchRuntime.shared
  let id: String
  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: 6) {
        if !rt.error.isEmpty { Label(rt.error, systemImage: "exclamationmark.triangle").font(.footnote) }
        if let s = rt.screen {
          if s.canBack { Button { rt.back() } label: { Label("Back", systemImage: "chevron.left") }.buttonStyle(.bordered) }
          WNodeView(n: s.tree, rt: rt)
          if !rt.syncNote.isEmpty { Text(rt.syncNote).font(.footnote).foregroundStyle(.orange) } // data waiting to reach the iPhone: never silent
          if !s.said.isEmpty { Text(s.said).font(.footnote).foregroundStyle(.secondary) }
        } else if rt.error.isEmpty { ProgressView() }
      }.padding(.horizontal, 2)
    }
    .navigationTitle(rt.app?.name ?? id)
    .onAppear { if rt.app?.id != id { rt.open(id) } }
    .onDisappear { rt.close() }
  }
}

/// The apps on this watch, each runs here with no iPhone.
struct WatchApps: View {
  var body: some View {
    List(installedApps(), id: \.self) { id in NavigationLink(id.replacingOccurrences(of: "-", with: " ").capitalized) { AppScreen(id: id) } }.navigationTitle("Apps")
  }
}
