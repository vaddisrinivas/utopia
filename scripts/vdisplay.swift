// A second, invisible screen for GUI checks while someone uses the Mac: test windows (the Mac app with `--screen <id>`) go there,
// cua-driver drives them by pid, and the person's own display never sees them. The display lasts while this process runs.
//   swiftc -O -import-objc-header scripts/vdisplay.h scripts/vdisplay.swift -o /tmp/vdisplay && /tmp/vdisplay [1440x900] [idfile]
//   screenshot: screencapture -x -D <index it prints> shot.png
import AppKit
import CoreGraphics

let args = CommandLine.arguments.dropFirst()
let size = (args.first(where: { !$0.hasPrefix("/") && $0.contains("x") }) ?? "1440x900").split(separator: "x").compactMap { UInt32($0) }
let (w, h) = size.count == 2 ? (size[0], size[1]) : (1440, 900)
let idFile = args.first(where: { $0.hasPrefix("/") })

let d = CGVirtualDisplayDescriptor()
d.queue = DispatchQueue.main
d.name = "Utopia test display"
d.maxPixelsWide = w; d.maxPixelsHigh = h
d.sizeInMillimeters = CGSize(width: Double(w) / 96 * 25.4, height: Double(h) / 96 * 25.4) // ~96 dpi: 1x, so screenshots are true size
d.productID = 0x7531; d.vendorID = 0x7531; d.serialNum = 1
d.terminationHandler = { _, _ in exit(0) }

guard let display = CGVirtualDisplay(descriptor: d) else { FileHandle.standardError.write("vdisplay: no virtual display (macOS 11+ only)\n".data(using: .utf8)!); exit(1) }
let s = CGVirtualDisplaySettings()
s.hiDPI = 0
s.modes = [CGVirtualDisplayMode(width: w, height: h, refreshRate: 60)]
guard display.apply(s) else { FileHandle.standardError.write("vdisplay: settings refused\n".data(using: .utf8)!); exit(1) }
let id = display.displayID

// Past the far right of every real display, its top at their bottom: only a corner touches, so the pointer rarely strays onto it.
DispatchQueue.main.asyncAfter(deadline: .now() + 1) {
  var n: UInt32 = 0; CGGetActiveDisplayList(0, nil, &n)
  var ids = [CGDirectDisplayID](repeating: 0, count: Int(n)); CGGetActiveDisplayList(n, &ids, &n)
  let others = ids.filter { $0 != id }.map { CGDisplayBounds($0) }
  let x = Int32(others.map(\.maxX).max() ?? 0), y = Int32(others.map(\.maxY).max() ?? 0)
  var cfg: CGDisplayConfigRef?
  if CGBeginDisplayConfiguration(&cfg) == .success { CGConfigureDisplayOrigin(cfg, id, x, y); CGCompleteDisplayConfiguration(cfg, .forSession) }
  DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) {
    let b = CGDisplayBounds(id), index = (ids.firstIndex(of: id) ?? Int(n) - 1) + 1
    print("display \(id) index \(index) at \(Int(b.minX)),\(Int(b.minY)) \(Int(b.width))x\(Int(b.height))")
    if let f = idFile { try? "\(id)\n".write(toFile: f, atomically: true, encoding: .utf8) }
    fflush(stdout)
  }
}
signal(SIGTERM) { _ in exit(0) }
signal(SIGINT) { _ in exit(0) }
RunLoop.main.run()
