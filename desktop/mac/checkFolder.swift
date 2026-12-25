// The chosen folder (ops/Folder.swift) against real temporary folders: gone, moved, replaced, read-only, full disk, links that lead out, two Macs
// on one folder, iCloud placeholders. Run by check.swift (scripts/mac.sh check). Opens no panel and touches nothing outside its temporary folder.
import Foundation

func checkFolder(_ expect: (Bool, String) -> Void) {
  let fm = FileManager.default, root = fm.temporaryDirectory.appendingPathComponent("utopia-folder-\(UUID().uuidString)")
  defer { try? fm.removeItem(at: root) }
  func url(_ p: String) -> URL { root.appendingPathComponent(p) }
  func make(_ p: String) { try? fm.createDirectory(at: url(p), withIntermediateDirectories: true) }
  func text(_ p: String) -> String? { try? String(contentsOf: url(p), encoding: .utf8) }
  func put(_ p: String, _ s: String) { try? Data(s.utf8).write(to: url(p)) }
  func why<T>(_ f: () throws -> T) -> String? { do { _ = try f(); return nil } catch { return (error as? Refused)?.why ?? "\(error)" } }
  make("lib"); make("outside")
  put("outside/secret.txt", "secret")
  guard let f = try? ChosenFolder(chosen: url("lib")), let again = ChosenFolder(saved: f.saved) else { return expect(false, "a folder can be chosen") }
  let index = "utopia.json"

  expect((try? f.list()) == [] && (try? f.read(index)) == .some(nil), "an empty folder: no files, and a missing one reads as none")
  try? f.write(index, Data("one".utf8))
  expect(text("lib/utopia.json") == "one" && (try? again.read(index)) == Data("one".utf8), "written, and read by the folder as kept after a restart")
  try? again.write(index, Data("two".utf8))
  expect((try? f.read(index)) == Data("two".utf8) && (try? fm.contentsOfDirectory(atPath: url("lib").path)) == [index], "two Macs on one folder: each sees the other's write, no temporary file is left")

  for n in ["..", ".", "", "../outside/secret.txt", "a/b", url("outside/secret.txt").path, ".hidden", "a\0b", String(repeating: "a", count: 300)] {
    expect(why { try f.read(n) } == "folder:name" && why { try f.write(n, Data()) } == "folder:name" && why { try f.remove(n) } == "folder:name", "not a file name, refused: \(n)")
  }
  put("lib/holiday.jpg", "mine")
  expect(why { try f.write("holiday.jpg", Data()) } == "folder:name" && why { try f.remove("holiday.jpg") } == "folder:name" && text("lib/holiday.jpg") == "mine", "a file that isn't Utopia's is never written or removed")
  expect((try? f.read("holiday.jpg")) == Data("mine".utf8) && (try? f.list())?.contains("holiday.jpg") == true, "but it can be shown")

  try? fm.createSymbolicLink(at: url("lib/notes.data.json"), withDestinationURL: url("outside/secret.txt"))
  try? fm.createSymbolicLink(at: url("lib/out"), withDestinationURL: url("outside"))
  expect(why { try f.read("notes.data.json") } == "folder:link" && why { try f.write("notes.data.json", Data("x".utf8)) } == "folder:link" && why { try f.remove("notes.data.json") } == "folder:link", "a link that leads out: not read, written or removed")
  expect(text("outside/secret.txt") == "secret" && why { try f.read("out") } == "folder:link" && why { try f.read("out/secret.txt") } == "folder:name", "nothing is reached through it")
  let listed = (try? f.list()) ?? []
  expect(listed.contains("notes.data.json") && !listed.contains("out"), "a link under one of Utopia's names is listed (so it isn't taken as deleted); another link isn't")
  try? fm.removeItem(at: url("lib/notes.data.json"))

  put("lib/.habits.data.json.icloud", "placeholder")
  expect((try? f.list())?.contains("habits.data.json") == true && why { try f.read("habits.data.json") } == "folder:cloud", "an iCloud placeholder is listed and not read as missing")
  expect(why { try f.write("habits.data.json", Data()) } == "folder:cloud" && why { try f.remove("habits.data.json") } == "folder:cloud", "nor written over or removed")
  try? fm.removeItem(at: url("lib/.habits.data.json.icloud"))

  let real = ChosenFolder.put
  ChosenFolder.put = { _, _, _ in errno = ENOSPC; return -1 }
  expect(why { try f.write(index, Data("three".utf8)) } == "folder:full" && text("lib/utopia.json") == "two", "a full disk says so and keeps the old file")
  ChosenFolder.put = real
  expect((try? fm.contentsOfDirectory(atPath: url("lib").path))?.contains { $0.hasPrefix(".utopia-tmp") } == false, "and leaves no half file")

  chmod(url("lib/utopia.json").path, 0o444)
  expect(why { try f.write(index, Data("x".utf8)) } == "folder:readonly" && text("lib/utopia.json") == "two", "a read-only file is not replaced")
  chmod(url("lib/utopia.json").path, 0o644)
  chmod(url("lib").path, 0o555)
  expect(why { try f.write(index, Data("x".utf8)) } == "folder:readonly" && why { try f.remove(index) } == "folder:readonly" && text("lib/utopia.json") == "two", "a read-only folder says so")
  chmod(url("lib").path, 0o755)

  try? fm.moveItem(at: url("lib"), to: url("moved"))
  expect(why { try f.list() } == "folder:gone" && why { try f.read(index) } == "folder:gone" && why { try f.write(index, Data()) } == "folder:gone" && !fm.fileExists(atPath: url("lib").path), "moved: says so, and the folder is not made again")
  expect(text("moved/utopia.json") == "two", "and nothing is written where it went")
  try? fm.createSymbolicLink(at: url("lib"), withDestinationURL: url("outside"))
  expect(why { try f.write(index, Data()) } == "folder:gone" && !fm.fileExists(atPath: url("outside/utopia.json").path), "a link put in its place is not followed")
  try? fm.removeItem(at: url("lib"))
  make("lib")
  expect(why { try f.write(index, Data()) } == "folder:other" && why { try f.list() } == "folder:other" && !fm.fileExists(atPath: url("lib/utopia.json").path), "another folder at the same path gets nothing")
  let unplugged = ChosenFolder(path: "/Volumes/utopia-no-such-disk/lib", inode: 1, volume: nil)
  expect(why { try unplugged.write(index, Data()) } == "folder:disk", "a disk that isn't connected")
  expect(ChosenFolder(saved: ["path": "relative"]) == nil && ChosenFolder(saved: [:]) == nil, "a damaged setting is no folder")
}
