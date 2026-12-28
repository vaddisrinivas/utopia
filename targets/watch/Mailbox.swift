import CryptoKit
import Foundation
import Security
import SwiftUI

/// The watch on its own (docs/decisions/0055-the-watch-on-its-own.md; the phone end is packages/device/watchPost.ts): with the iPhone out of reach, an LTE or Wi-Fi watch
/// reads the glance from, and sends its asks through, the relay's mailbox, sealed end to end (x25519, HKDF, AES-GCM, the device ring's own seal). The watch's key
/// is made here and never leaves the Keychain; the iPhone pairs it once over WatchConnectivity and answers with the relay, a room only the two can name, the
/// iPhone's public key and the ask key. Asks wait here until an answer comes, so a mailbox that expires in between loses nothing.
@MainActor
final class Mailbox: ObservableObject {
  struct Pairing: Codable { let relay: String; let room: String; let box: String; let phone: String; let mac: String }
  @Published var paired: Pairing?
  @Published var status = ""
  private weak var link: Link?
  /// Own data, device to device (ADR 0074, ADR 0069): an app's data that changed here goes out through the relay, sealed like an ask; another device's comes in to `onSync`.
  /// Unknown message kinds are ignored on every device, so the iPhone and the relay never break on these. What waits to go is queued in the runtime (outbox) until something takes it.
  var onSync: ((String, String) -> Void)?
  private var after = 0
  private var task: Task<Void, Never>?
  var pending: [String: String] { get { UserDefaults.standard.dictionary(forKey: "mailbox.pending") as? [String: String] ?? [:] } set { UserDefaults.standard.set(newValue, forKey: "mailbox.pending") } }

  func start(_ link: Link) {
    self.link = link
    if let d = UserDefaults.standard.data(forKey: "mailbox.pairing"), let p = try? JSONDecoder().decode(Pairing.self, from: d) { paired = p; run() }
  }

  /// The pairing request for the iPhone: the watch's public key.
  var request: [String: Any] { ["v": 1, "t": "pair", "pub": (try? key())?.publicKey.rawRepresentation.hex ?? ""] }

  /// The room the iPhone says it holds, "" for none. Another than the pairing's: this iPhone took an older one's place and sends no newer apps. Nothing is deleted.
  static func heard(_ json: String) { if let o = (try? JSONSerialization.jsonObject(with: Data(json.utf8))) as? [String: Any], let room = o["room"] as? String { UserDefaults.standard.set(room, forKey: "mailbox.phone") } }
  static var fed: Bool {
    guard let d = UserDefaults.standard.data(forKey: "mailbox.pairing"), let p = try? JSONDecoder().decode(Pairing.self, from: d) else { return false }
    return p.room == UserDefaults.standard.string(forKey: "mailbox.phone") ?? p.room
  }

  func keep(_ json: String) {
    guard let o = (try? JSONSerialization.jsonObject(with: Data(json.utf8))) as? [String: Any], let relay = o["relay"] as? String, let room = o["room"] as? String, let box = o["box"] as? String,
          let phone = o["phone"] as? String, let mac = o["mac"] as? String else { return }
    guard mac != paired?.mac, mac != UserDefaults.standard.string(forKey: "mailbox.ended") else { return } // the link repeats the one in use, or the one that was ended here
    let p = Pairing(relay: relay, room: room, box: box, phone: phone, mac: mac)
    guard p.relay.hasPrefix("https://"), let d = try? JSONEncoder().encode(p) else { status = "Needs an https relay"; return }
    UserDefaults.standard.set(d, forKey: "mailbox.pairing")
    paired = p; after = 0; status = "Paired"
    run()
    flush() // what was changed while unpaired goes now
  }

  /// Ends the pairing here, for good (`mailbox.ended`), and tells the iPhone.
  func unpair() {
    if let p = paired { UserDefaults.standard.set(p.mac, forKey: "mailbox.ended"); link?.tell(["v": 1, "t": "unpair", "room": p.room]) }
    task?.cancel(); UserDefaults.standard.removeObject(forKey: "mailbox.pairing"); paired = nil; status = ""
  }

  /// An ask for the iPhone, sealed into its mailbox; kept until an answer comes.
  func send(id: String, json: String) {
    pending[id] = json
    Task { _ = await post(json) }
  }

  /// Sends what is queued: each app with a change not yet sent (the runtime keeps the list, so it survives a restart and a watch that was never paired). The data goes out as a `sync` letter,
  /// sealed end to end through the relay when paired, and by the iPhone link's guaranteed queue; an app is cleared when either took it (the data is whole, so a newer letter replaces an older one).
  func flush() {
    guard !flushing else { again = true; return } // changed during a round: one more after it
    flushing = true
    Task { repeat { again = false; await sendQueued() } while again; flushing = false }
  }
  private var flushing = false, again = false

  private func sendQueued() async {
    let rt = WatchRuntime.shared
    rt.start()
    guard let d = rt.call("pending").data(using: .utf8), let list = (try? JSONSerialization.jsonObject(with: d)) as? [[Any]] else { return }
    for e in list {
      guard let app = e.first as? String, let n = e.last as? Int else { continue }
      guard let o = (try? JSONSerialization.jsonObject(with: Data(rt.call("syncOut", app, String(n)).utf8))) as? [String: Any] else { continue }
      let letters = o["letters"] as? [String] ?? [], big = o["big"] as? Bool ?? false
      var took = o["done"] as? Bool ?? false // unknown app: nothing to send
      if big { // data too big for one letter goes in parts, by the relay only; the iPhone's ack clears it, and a drop is resent next round
        if paired != nil { for l in letters { if !(await post(l)) { break } } } else { _ = rt.call("idle", app) }
      } else if let letter = letters.first {
        if link?.sendSync(app: app, letter: letter) == true { took = true }
        if paired != nil, await post(letter) { took = true }
      }
      if took { _ = rt.call("sent", app, String(n)) }
    }
    if rt.app != nil { rt.refresh() } // the status line under the app
  }

  private func run() {
    task?.cancel()
    task = Task { [weak self] in
      while !Task.isCancelled, let self {
        await self.poll()
        for (_, j) in self.pending { _ = await self.post(j) } // still unanswered: the mailbox may have expired
        await self.sendQueued()
        try? await Task.sleep(nanoseconds: 30_000_000_000)
      }
    }
  }

  private func call(_ method: String, _ path: String, _ body: Data? = nil) async -> Data? {
    guard let p = paired, let url = URL(string: "\(p.relay)/signal/\(p.room)\(path)") else { return nil }
    var r = URLRequest(url: url, timeoutInterval: 20)
    r.httpMethod = method
    if let body { r.httpBody = body; r.setValue("application/json", forHTTPHeaderField: "content-type") }
    guard let (d, res) = try? await URLSession.shared.data(for: r), (res as? HTTPURLResponse)?.statusCode == 200 else { return nil }
    return d
  }

  private func post(_ ask: String) async -> Bool {
    guard let p = paired, let phone = Data(hex: p.phone), let mac = Data(hex: p.mac) else { return false }
    let tag = Data(HMAC<SHA256>.authenticationCode(for: Data(ask.utf8), using: SymmetricKey(data: mac))).hex
    guard let plain = try? JSONSerialization.data(withJSONObject: ["ask": ask, "mac": tag]), let blob = try? seal(plain, to: phone, ctx: "watch:ask"),
          let body = try? JSONSerialization.data(withJSONObject: ["from": p.box, "blob": blob.hex]) else { return false }
    _ = await call("PUT", "")
    return await call("POST", "/h", body) != nil
  }

  private func poll() async {
    guard let p = paired, let d = await call("GET", "/\(p.box)?after=\(after)&wait=0"), let o = (try? JSONSerialization.jsonObject(with: d)) as? [String: Any], let msgs = o["msgs"] as? [[String: Any]] else {
      if paired != nil { _ = await call("PUT", "") }
      return
    }
    if msgs.isEmpty { after = 0 } // none left: from the start, as a room made anew numbers from 1
    var glance: String?
    for m in msgs {
      after = max(after, m["n"] as? Int ?? 0)
      guard let h = m["blob"] as? String, let b = Data(hex: h), let plain = try? open(b, ctx: "watch:\(p.box)"),
            let text = (try? JSONSerialization.jsonObject(with: plain, options: .fragmentsAllowed)) as? String, let j = (try? JSONSerialization.jsonObject(with: Data(text.utf8))) as? [String: Any] else { continue }
      if j["t"] as? String == "glance" { glance = text }
      if j["t"] as? String == "sync", let app = j["app"] as? String, let d = j["data"] as? String { onSync?(app, d) }
      if ["app", "data", "ack"].contains(j["t"] as? String ?? "") { // an app or an app's data in parts, or the iPhone's ack
        let r = WatchRuntime.shared.receive(text)
        if let ack = r["ack"] as? String { _ = await post(ack) }
        if let id = r["data"] as? String { let d = WatchRuntime.shared.call("held", id); if !d.isEmpty { onSync?(id, d) } }
        if WatchRuntime.shared.app != nil { WatchRuntime.shared.refresh() }
      }
      if j["t"] as? String == "done" { link?.done(j) }
    }
    if let glance { link?.store.keep(glance); status = "Updated" }
  }

  // MARK: the seal (packages/sync/devicekeys.ts wrap and unwrap)

  private static let info = Data("utopia/devices/v1/wrap".utf8)
  private func key() throws -> Curve25519.KeyAgreement.PrivateKey {
    let q: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrAccount as String: "utopia.watch.key", kSecReturnData as String: true]
    var out: CFTypeRef?
    if SecItemCopyMatching(q as CFDictionary, &out) == errSecSuccess, let d = out as? Data { return try Curve25519.KeyAgreement.PrivateKey(rawRepresentation: d) }
    let k = Curve25519.KeyAgreement.PrivateKey()
    SecItemAdd([kSecClass as String: kSecClassGenericPassword, kSecAttrAccount as String: "utopia.watch.key", kSecValueData as String: k.rawRepresentation, kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly] as CFDictionary, nil)
    return k
  }

  private func open(_ b: Data, ctx: String) throws -> Data {
    let me = try key(), epk = Data(b.prefix(32)), nonce = Data(b[b.startIndex + 32 ..< b.startIndex + 44]), rest = Data(b.dropFirst(44))
    let shared = try me.sharedSecretFromKeyAgreement(with: Curve25519.KeyAgreement.PublicKey(rawRepresentation: epk))
    let k = shared.hkdfDerivedSymmetricKey(using: SHA256.self, salt: epk + me.publicKey.rawRepresentation, sharedInfo: Self.info, outputByteCount: 32)
    return try AES.GCM.open(AES.GCM.SealedBox(nonce: AES.GCM.Nonce(data: nonce), ciphertext: rest.dropLast(16), tag: rest.suffix(16)), using: k, authenticating: Data(ctx.utf8))
  }

  private func seal(_ plain: Data, to pub: Data, ctx: String) throws -> Data {
    let e = Curve25519.KeyAgreement.PrivateKey(), epk = e.publicKey.rawRepresentation
    let shared = try e.sharedSecretFromKeyAgreement(with: Curve25519.KeyAgreement.PublicKey(rawRepresentation: pub))
    let k = shared.hkdfDerivedSymmetricKey(using: SHA256.self, salt: epk + pub, sharedInfo: Self.info, outputByteCount: 32)
    let box = try AES.GCM.seal(plain, using: k, authenticating: Data(ctx.utf8))
    return epk + Data(box.nonce) + box.ciphertext + box.tag
  }
}

extension Data {
  var hex: String { map { String(format: "%02x", $0) }.joined() }
  init?(hex: String) {
    guard hex.count % 2 == 0 else { return nil }
    var d = Data(), i = hex.startIndex
    while i < hex.endIndex { let j = hex.index(i, offsetBy: 2); guard let b = UInt8(hex[i ..< j], radix: 16) else { return nil }; d.append(b); i = j }
    self = d
  }
}

/// Use the watch with no iPhone near: pair once while it is, then the glance and asks go through the relay.
struct OnItsOwn: View {
  @ObservedObject var link: Link
  @ObservedObject var box: Mailbox
  init(link: Link) { self.link = link; box = link.mailbox }
  var body: some View {
    List {
      if box.paired == nil {
        Text("Keep your iPhone near once, with sync on a relay. After that this watch reads your day and sends asks on its own network.").font(.footnote)
        Button("Pair with iPhone") { link.pair() }
      } else {
        Label("Works without your iPhone", systemImage: "checkmark.circle").foregroundStyle(.green)
        Button("Unpair", role: .destructive) { box.unpair() }
      }
      if !box.status.isEmpty { Text(box.status).font(.footnote).foregroundStyle(.secondary) }
    }.navigationTitle("Own network")
  }
}
