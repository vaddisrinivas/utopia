// Non-camera smoke for modules/utopia-ar/ios (NA, ADR 0072): scene parsing, the spatial-audio graph, physics setup and world-map storage, run on an iOS simulator (smoke/run-ios.sh).
// An ARSession can't run in a simulator; everything the session would call is checked here.
import ARKit
import AVFoundation
import Foundation
import RealityKit

var failures = 0
func check(_ ok: Bool, _ what: String) { print(ok ? "ok   \(what)" : "FAIL \(what)"); if !ok { failures += 1 } }
func near(_ a: Float, _ b: Float, _ e: Float = 0.001) -> Bool { abs(a - b) < e }

let tmp = FileManager.default.temporaryDirectory.appendingPathComponent("utopia-ar-smoke-\(getpid())", isDirectory: true)
try? FileManager.default.createDirectory(at: tmp, withIntermediateDirectories: true)
defer { try? FileManager.default.removeItem(at: tmp) }

// a mono 440 Hz wav, 0.2 s
let wav = tmp.appendingPathComponent("ping.wav")
do {
  let fmt = AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: 22050, channels: 1, interleaved: false)!
  let buf = AVAudioPCMBuffer(pcmFormat: fmt, frameCapacity: 4410)!
  buf.frameLength = 4410
  for i in 0..<4410 { buf.floatChannelData![0][i] = sin(Float(i) * 2 * .pi * 440 / 22050) * 0.2 }
  let f = try AVAudioFile(forWriting: wav, settings: fmt.settings)
  try f.write(from: buf)
} catch { print("FAIL wav: \(error)"); exit(1) }

// 1. scene parsing: the JSON the JS adapter writes (packages/scene/native.ts; test/scene.test.ts keeps the fixture equal to it)
let fixturePath = CommandLine.arguments.count > 1 ? CommandLine.arguments[1] : "scene.fixture.json"
let json = (try! String(contentsOfFile: fixturePath, encoding: .utf8)).replacingOccurrences(of: "file:///ping.wav", with: "file://" + wav.path)
guard let scene = ArScene.decode(json) else { print("FAIL decode scene"); exit(1) }
check(scene.audio.count == 1 && scene.audio[0].anchor == "image:board" && scene.audio[0].loop && scene.audio[0].maxDistance == 8, "scene: audio source decoded with its anchor, loop, maxDistance")
check(scene.bodies.count == 1 && scene.bodies[0].body == "dynamic" && scene.bodies[0].mass == 2 && scene.bodies[0].shape == "sphere", "scene: physics body decoded")
check(scene.persist == ScenePersist(key: "echo", scope: "workspace"), "scene: persist key and scope decoded")
check(ArScene.decode("not json") == nil && ArScene.decode("{}") == ArScene.empty, "scene: junk is nil, {} is empty")
print("summary \(scene.summary)")
check(scene.summary == "{\"audio\":1,\"bodies\":1,\"persist\":{\"key\":\"echo\",\"scope\":\"workspace\"}}", "scene: summary")

// 2. spatial audio: the same level numbers as packages/scene audioSources, and the AVAudioEngine graph
let s = scene.audio[0]
check(near(ArSpatialAudio.gain(s, distance: 0.5), 1) && near(ArSpatialAudio.gain(s, distance: 3), 1.0 / 3) && ArSpatialAudio.gain(s, distance: 9) == 0, "audio: inverse-distance gain (1 within ref, 1/3 at 3 m, 0 past max)")
var mute = s; mute.spatial = false; mute.volume = 0.5
check(ArSpatialAudio.gain(mute, distance: 100) == 0.5, "audio: a non-spatial source is its volume at any distance")
let audio = ArSpatialAudio()
let wired = audio.load(scene.audio + [SceneAudio(id: "gone", anchor: nil, uri: "file:///nope.wav", position: [0, 0, 0], spatial: true, loop: false, volume: 1, refDistance: 1, maxDistance: 5, rolloff: 1)])
check(wired == 1 && audio.skipped == ["gone"], "audio: one source wired, the unreadable file skipped by id")
check(audio.engine.attachedNodes.contains(audio.environment), "audio: AVAudioEnvironmentNode attached")
check(audio.environment.renderingAlgorithm == .HRTFHQ, "audio: HRTF rendering")
var board = matrix_identity_float4x4
board.columns.3 = SIMD4<Float>(2, 0, 0, 1)
audio.update(listener: matrix_identity_float4x4, anchors: ["image:board": board])
let p = audio.players["bell"]!
check(near(p.position.x, 2) && near(p.position.y, 0.2) && near(p.position.z, 0), "audio: source follows its anchor to world (2, 0.2, 0)")
check(near(p.volume, 1 / (1 + 1.0099), 0.002), "audio: level from distance 2.01 m = \(p.volume)")
var far = matrix_identity_float4x4
far.columns.3 = SIMD4<Float>(40, 0, 0, 1)
audio.update(listener: matrix_identity_float4x4, anchors: ["image:board": far])
check(audio.players["bell"]!.volume == 0, "audio: silent past maxDistance when the anchor moves away")
let started = audio.start()
print("info engine started: \(started) (false is expected on a headless simulator with no output device)")
print("graph \(audio.summary)")
audio.stop()

// 3. physics on RealityKit
let root = Entity()
let n0 = ModelEntity(mesh: .generateSphere(radius: 0.05)); n0.name = "n0"
let n1 = ModelEntity(mesh: .generateBox(size: 1)); n1.name = "n1"
root.addChild(n0); root.addChild(n1)
let bodies = scene.bodies + [SceneBody(id: "floor", anchor: nil, body: "static", shape: "box", mass: 0, restitution: 0.3, friction: 0.5, position: [0, 0, 0], size: [4, 0.1, 4])]
let done = ArPhysics.apply(bodies, ids: ["ball", "floor"], to: root)
check(done == ["ball", "floor"], "physics: both bodies set up by file id")
check(n0.components[PhysicsBodyComponent.self]?.mode == .dynamic && n1.components[PhysicsBodyComponent.self]?.mode == .static, "physics: dynamic ball, static floor")
check(near(n0.components[PhysicsBodyComponent.self]?.massProperties.mass ?? 0, 2), "physics: mass from the scene")
check(n0.components[CollisionComponent.self] != nil, "physics: collision shape set")
check(ArPhysics.apply([SceneBody(id: "x", anchor: nil, body: "dynamic", shape: "box", mass: 1, restitution: 0, friction: 0, position: [0, 0, 0], size: [1, 1, 1])], ids: ["ball"], to: root).isEmpty, "physics: a body with no node in the file is skipped")
check(ArPhysics.floor().components[PhysicsBodyComponent.self]?.mode == .static, "physics: the invisible floor is static")

// 4. world-map storage keyed by persist {key, scope}
ArWorldStore.root = tmp.appendingPathComponent("utopia-ar")
check(ArWorldStore.clean("../../etc/pass wd") == "______etc_pass_wd" && ArWorldStore.clean("") == "_", "store: a key can't escape its folder")
let u = ArWorldStore.url(key: "echo", scope: "workspace"), d = ArWorldStore.url(key: "echo", scope: "device")
check(u.path.contains("/workspace/echo.worldmap") && d.path.contains("/device/echo.worldmap") && u != d, "store: scope picks the folder, key the file")
check(!ArWorldStore.exists(key: "echo", scope: "device") && ArWorldStore.load(key: "echo", scope: "device") == nil, "store: nothing saved yet")
// (an ARWorldMap can only come from a running ARSession, so the bytes stand in; the archive step is checked on bytes that are not a map)
let blob = Data((0..<4096).map { UInt8(truncatingIfNeeded: $0 &* 31) })
do {
  try ArWorldStore.saveData(blob, key: "echo", scope: "device")
  check(ArWorldStore.exists(key: "echo", scope: "device") && !ArWorldStore.exists(key: "echo", scope: "workspace"), "store: saved under its own scope only")
  check(ArWorldStore.loadData(key: "echo", scope: "device") == blob, "store: the same bytes come back")
  check(ArWorldStore.load(key: "echo", scope: "device") == nil, "store: bytes that are not a map don't restore as one (a fresh session starts instead)")
  try ArWorldStore.saveData(Data([1]), key: "echo", scope: "device")
  check(ArWorldStore.loadData(key: "echo", scope: "device") == Data([1]), "store: saving again replaces")
  ArWorldStore.remove(key: "echo", scope: "device")
  check(!ArWorldStore.exists(key: "echo", scope: "device"), "store: removed")
} catch { check(false, "store: save threw \(error)") }

print(failures == 0 ? "ALL OK" : "\(failures) FAILED")
exit(failures == 0 ? 0 : 1)
