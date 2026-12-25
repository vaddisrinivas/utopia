import AVFoundation
import simd

/// Spatial audio for a scene's sound sources: one AVAudioEnvironmentNode (HRTF) as the room, one AVAudioPlayerNode per source positioned in it, the listener moved with the camera.
/// Level by distance is the scene's own inverse model (WebAudio's inverse distance), set as each player's volume, so a scene sounds alike on every device; the node only places the sound (direction, HRTF).
final class ArSpatialAudio {
  let engine = AVAudioEngine()
  let environment = AVAudioEnvironmentNode()
  private(set) var players: [String: AVAudioPlayerNode] = [:]
  private(set) var sources: [String: SceneAudio] = [:]
  private(set) var skipped: [String] = []
  private var scheduled = Set<String>()

  init() {
    engine.attach(environment)
    engine.connect(environment, to: engine.mainMixerNode, format: nil)
    environment.renderingAlgorithm = .HRTFHQ
    environment.distanceAttenuationParameters.rolloffFactor = 0 // level is ours (gain), direction is the node's
    environment.listenerPosition = AVAudio3DPoint(x: 0, y: 0, z: 0)
    environment.listenerVectorOrientation = AVAudio3DVectorOrientation(forward: AVAudio3DVector(x: 0, y: 0, z: -1), up: AVAudio3DVector(x: 0, y: 1, z: 0))
  }

  /// The numbers: 0 past `maxDistance`, else volume * ref / (ref + rolloff * (max(d, ref) - ref)); a non-spatial source is just its volume.
  static func gain(_ s: SceneAudio, distance d: Float) -> Float {
    if !s.spatial { return s.volume }
    if d > s.maxDistance { return 0 }
    return s.volume * (s.refDistance / (s.refDistance + s.rolloff * (max(d, s.refDistance) - s.refDistance)))
  }

  static func path(_ uri: String) -> String { uri.hasPrefix("file://") ? (URL(string: uri)?.path ?? uri) : uri }

  /// Builds the graph for `scene.audio`; a source whose file can't be opened is skipped (named in `skipped`). Returns how many sources are wired. Nothing plays until `start()`.
  @discardableResult func load(_ audio: [SceneAudio]) -> Int {
    for s in audio {
      guard let file = try? AVAudioFile(forReading: URL(fileURLWithPath: ArSpatialAudio.path(s.uri))) else { skipped.append(s.id); continue }
      let node = AVAudioPlayerNode()
      engine.attach(node)
      let format = file.processingFormat
      engine.connect(node, to: environment, format: format.channelCount == 1 ? format : AVAudioFormat(standardFormatWithSampleRate: format.sampleRate, channels: 1))
      node.sourceMode = s.spatial ? .spatializeIfMono : .bypass
      node.renderingAlgorithm = .HRTFHQ
      node.position = AVAudio3DPoint(x: s.position[safe: 0], y: s.position[safe: 1], z: s.position[safe: 2])
      node.volume = s.volume
      if s.loop, let buf = AVAudioPCMBuffer(pcmFormat: file.processingFormat, frameCapacity: AVAudioFrameCount(file.length)), (try? file.read(into: buf)) != nil {
        node.scheduleBuffer(buf, at: nil, options: .loops)
        scheduled.insert(s.id)
      } else if let buf = AVAudioPCMBuffer(pcmFormat: file.processingFormat, frameCapacity: AVAudioFrameCount(file.length)), (try? file.read(into: buf)) != nil {
        node.scheduleBuffer(buf, at: nil, options: [])
        scheduled.insert(s.id)
      }
      players[s.id] = node
      sources[s.id] = s
    }
    return players.count
  }

  /// Starts the engine and every source. false when the device has no audio output to start (a headless simulator).
  @discardableResult func start() -> Bool {
    #if os(iOS)
    try? AVAudioSession.sharedInstance().setCategory(.playback, mode: .default, options: [.mixWithOthers])
    try? AVAudioSession.sharedInstance().setActive(true)
    #endif
    engine.prepare()
    guard (try? engine.start()) != nil else { return false }
    for (id, p) in players where scheduled.contains(id) { p.play() }
    return true
  }

  /// Moves the listener to the camera and every source to where its anchor now puts it (`anchors`: anchor id to world transform; missing or "world": the origin), and sets each level.
  func update(listener: simd_float4x4, anchors: [String: simd_float4x4]) {
    let lp = listener.columns.3
    environment.listenerPosition = AVAudio3DPoint(x: lp.x, y: lp.y, z: lp.z)
    let fwd = -listener.columns.2, up = listener.columns.1
    environment.listenerVectorOrientation = AVAudio3DVectorOrientation(forward: AVAudio3DVector(x: fwd.x, y: fwd.y, z: fwd.z), up: AVAudio3DVector(x: up.x, y: up.y, z: up.z))
    for (id, s) in sources {
      guard let node = players[id] else { continue }
      let base = s.anchor.flatMap { anchors[$0] } ?? matrix_identity_float4x4
      let w = base * SIMD4<Float>(s.position[safe: 0], s.position[safe: 1], s.position[safe: 2], 1)
      node.position = AVAudio3DPoint(x: w.x, y: w.y, z: w.z)
      node.volume = ArSpatialAudio.gain(s, distance: simd_distance(SIMD3(w.x, w.y, w.z), SIMD3(lp.x, lp.y, lp.z)))
    }
  }

  private var away = false

  /// Silent while the app is in the background (its audio mode would otherwise keep the room playing), and on again with it.
  func pause() {
    guard engine.isRunning else { return }
    away = true
    engine.pause()
  }

  func resume() {
    guard away, (try? engine.start()) != nil else { return }
    away = false
    for (id, p) in players where scheduled.contains(id) { p.play() }
  }

  func stop() {
    away = false
    for p in players.values { p.stop() }
    engine.stop()
  }

  /// What the graph holds, as JSON, for a check without a speaker.
  var summary: String {
    let o: [String: Any] = ["sources": players.count, "skipped": skipped.sorted(), "environment": engine.attachedNodes.contains(environment), "algorithm": "HRTFHQ", "running": engine.isRunning]
    return (try? JSONSerialization.data(withJSONObject: o, options: [.sortedKeys])).flatMap { String(data: $0, encoding: .utf8) } ?? "{}"
  }
}

extension Array where Element == Float {
  subscript(safe i: Int) -> Float { indices.contains(i) ? self[i] : 0 }
}
