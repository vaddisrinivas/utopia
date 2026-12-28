// play { url | data (base64), mime?, title? } → plays it (AVPlayer), and says { do: "end" } when it is over; play { stop: true } ends it; and shows it in Now Playing with Play / Pause on the media keys (MediaPlayer).
// record → "recording"; again → { data, mime } of what was said (AVAudioRecorder). dictate { lang? } → the words said, as text (Speech); the page's {"native": "dictate"} comes here.
import AVFoundation
import Foundation
import MediaPlayer
import Speech
import UniformTypeIdentifiers

enum Play: MacOp {
  static let name = "play"
  static let native = false
  nonisolated(unsafe) static var player: AVPlayer?
  nonisolated(unsafe) static var over: NSObjectProtocol?
  /// The sound in a file while it plays: it can be from a locked app, so it goes with the player.
  nonisolated(unsafe) static var held: URL?
  static func file(_ mime: String?) -> URL {
    let kind = mime?.split(separator: ";").first.flatMap { UTType(mimeType: $0.trimmingCharacters(in: .whitespaces)) }
    return FileManager.default.temporaryDirectory.appendingPathComponent("utopia-play-\(UUID().uuidString).\(kind?.preferredFilenameExtension ?? "m4a")")
  }
  /// What an earlier run, or a version that kept them all, left behind.
  static func tidy() {
    let dir = FileManager.default.temporaryDirectory
    for n in (try? FileManager.default.contentsOfDirectory(atPath: dir.path)) ?? [] where n.hasPrefix("utopia-play-") || n.hasPrefix("utopia-rec-") { try? FileManager.default.removeItem(at: dir.appendingPathComponent(n)) }
  }
  static func stop() {
    held.map { try? FileManager.default.removeItem(at: $0) }
    held = nil
    guard player != nil else { return }
    player?.pause()
    player = nil
    over.map(NotificationCenter.default.removeObserver)
    over = nil
    MPNowPlayingInfoCenter.default().nowPlayingInfo = nil
  }
  static func run(_ a: [String: Any], _ ctx: Ctx) async throws -> Any? {
    if a["stop"] as? Bool == true { stop(); return nil }
    let url: URL
    if let s = a["url"] as? String, let u = URL(string: s) { url = u }
    else if let b64 = a["data"] as? String, let d = Data(base64Encoded: b64) {
      url = file(a["mime"] as? String)
      try d.write(to: url)
      if (try? await AVURLAsset(url: url).load(.isPlayable)) != true { try? FileManager.default.removeItem(at: url); throw Refused(why: "This Mac can't play that sound") } // the page plays it (WebM)
    } else { throw Refused(why: "play needs a url or audio") }
    stop()
    if url.isFileURL && url.lastPathComponent.hasPrefix("utopia-play-") { held = url }
    let item = AVPlayerItem(url: url)
    over = NotificationCenter.default.addObserver(forName: .AVPlayerItemDidPlayToEndTime, object: item, queue: .main) { _ in MainActor.assumeIsolated { stop(); ctx.emit("play", ["do": "end"]) } }
    player = AVPlayer(playerItem: item)
    player?.play()
    MPNowPlayingInfoCenter.default().nowPlayingInfo = [MPMediaItemPropertyTitle: (a["title"] as? String) ?? "Utopia"]
    let keys = MPRemoteCommandCenter.shared()
    for (c, go) in [(keys.playCommand, true), (keys.pauseCommand, false)] {
      c.removeTarget(nil)
      c.addTarget { _ in DispatchQueue.main.async { go ? Play.player?.play() : Play.player?.pause() }; return .success }
    }
    return nil
  }
}

/// The page is gone (⌘R, a crash): what it had running ends with it, or the next app's `record` would get this one's sound.
@MainActor func pageGone() {
  if let r = Record.rec { r.stop(); Record.rec = nil; try? FileManager.default.removeItem(at: r.url) }
  Dictate.current?.finish(.success(""))
  Play.stop()
  Awake.letGo()
  Radio.shared.letGo()
  SerialOpen.letGo()
  Scan.current?.finish(nil)
}

enum Record: MacOp {
  static let name = "record"
  static let native = false
  nonisolated(unsafe) static var rec: AVAudioRecorder?
  static func run(_ a: [String: Any], _ ctx: Ctx) async throws -> Any? {
    if let r = rec {
      r.stop()
      rec = nil
      defer { try? FileManager.default.removeItem(at: r.url) }
      return ["data": try Data(contentsOf: r.url).base64EncodedString(), "mime": "audio/mp4"]
    }
    guard await AVCaptureDevice.requestAccess(for: .audio) else { throw Refused(why: "The microphone is turned off for Utopia in System Settings") }
    let url = FileManager.default.temporaryDirectory.appendingPathComponent("utopia-rec-\(UUID().uuidString).m4a")
    let r = try AVAudioRecorder(url: url, settings: [AVFormatIDKey: kAudioFormatMPEG4AAC, AVSampleRateKey: 44100, AVNumberOfChannelsKey: 1])
    guard r.record() else { throw Refused(why: "Couldn't start recording") }
    rec = r
    return "recording"
  }
}

/// One dictation: the microphone into a speech request until a pause (1.5 s with nothing new), or 60 s.
@MainActor
final class Listen {
  let engine = AVAudioEngine(), request = SFSpeechAudioBufferRecognitionRequest()
  var task: SFSpeechRecognitionTask?, heard = "", quiet: Task<Void, Never>?, done: ((Result<String, Error>) -> Void)?
  func finish(_ r: Result<String, Error>) {
    guard let d = done else { return }
    done = nil
    quiet?.cancel()
    engine.stop()
    engine.inputNode.removeTap(onBus: 0)
    request.endAudio()
    task?.cancel()
    d(r)
  }
  func start(_ lang: String?) throws {
    let input = engine.inputNode, format = input.outputFormat(forBus: 0)
    guard format.sampleRate > 0 else { throw Refused(why: "This Mac has no microphone") } // installTap ends the app on 0 Hz
    guard let rec = SFSpeechRecognizer(locale: lang.map(Locale.init(identifier:)) ?? .current), rec.isAvailable else { throw Refused(why: "Speech recognition isn't available for this language") }
    request.shouldReportPartialResults = true
    task = rec.recognitionTask(with: request) { [weak self] r, e in
      Task { @MainActor in
        guard let self else { return }
        if let r { self.heard = r.bestTranscription.formattedString; self.hush(r.isFinal ? 0 : 1_500_000_000) }
        if e != nil { self.finish(self.heard.isEmpty ? .success("") : .success(self.heard)) }
      }
    }
    input.installTap(onBus: 0, bufferSize: 1024, format: format) { [request] b, _ in request.append(b) }
    engine.prepare()
    try engine.start()
    hush(60_000_000_000)
  }
  /// Ends the dictation after `ns` without anything new.
  func hush(_ ns: UInt64) {
    quiet?.cancel()
    quiet = Task { try? await Task.sleep(nanoseconds: ns); if !Task.isCancelled { self.finish(.success(self.heard)) } }
  }
}

enum Dictate: MacOp {
  static let name = "dictate"
  nonisolated(unsafe) static var current: Listen?
  static func run(_ a: [String: Any], _ ctx: Ctx) async throws -> Any? {
    current?.finish(.success(current?.heard ?? ""))
    guard await AVCaptureDevice.requestAccess(for: .audio) else { throw Refused(why: "The microphone is turned off for Utopia in System Settings") }
    guard await withCheckedContinuation({ (k: CheckedContinuation<Bool, Never>) in SFSpeechRecognizer.requestAuthorization { k.resume(returning: $0 == .authorized) } }) else { throw Refused(why: "Speech recognition is turned off for Utopia in System Settings") }
    let l = Listen()
    current = l
    return try await withCheckedThrowingContinuation { (k: CheckedContinuation<Any?, Error>) in
      l.done = { k.resume(with: $0.map { $0 as Any? }) }
      do { try l.start(a["lang"] as? String) } catch { l.finish(.failure(error)) }
    }
  }
}
