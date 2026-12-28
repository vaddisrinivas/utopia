package dev.utopia.wear

import android.content.Context
import android.os.Build
import com.google.android.gms.tasks.Tasks
import com.google.android.gms.wearable.Wearable
import java.net.HttpURLConnection
import java.util.concurrent.TimeUnit
import java.net.URL
import java.security.KeyFactory
import java.security.KeyPairGenerator
import java.security.SecureRandom
import java.security.spec.PKCS8EncodedKeySpec
import java.security.spec.X509EncodedKeySpec
import javax.crypto.Cipher
import javax.crypto.KeyAgreement
import javax.crypto.Mac
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec
import org.json.JSONArray
import org.json.JSONObject

/**
 * The watch on its own (docs/decisions/0057-the-watch-on-its-own.md; the phone end is packages/device/watchPost.ts): with the phone out of reach, a watch with its own
 * network reads the glance from, and sends its asks through, the relay's mailbox, sealed end to end (x25519, HKDF, AES-GCM: the device ring's seal). The key is made here
 * and stays in the app's private files; the phone pairs it once over the Data Layer and answers with the relay, a room only the two can name, its own public key and the
 * ask key. Asks wait in `pending.json` until an answer comes, so a mailbox that expired in between loses nothing. X25519 is in the platform from Android 13 (Wear OS 4).
 */
object Mailbox {
  val able get() = Build.VERSION.SDK_INT >= 33
  private val rnd = SecureRandom()
  private val INFO = "utopia/devices/v1/wrap".toByteArray()
  private val P8 = "302e020100300506032b656e04220420".chunked(2).map { it.toInt(16).toByte() }.toByteArray() // PKCS#8 header of a raw X25519 private key
  private val X509 = "302a300506032b656e032100".chunked(2).map { it.toInt(16).toByte() }.toByteArray()
  private fun hex(b: ByteArray) = b.joinToString("") { "%02x".format(it) }
  private fun unhex(s: String) = ByteArray(s.length / 2) { s.substring(it * 2, it * 2 + 2).toInt(16).toByte() }
  private fun prefs(ctx: Context) = ctx.getSharedPreferences("mailbox", Context.MODE_PRIVATE)
  fun pairing(ctx: Context): JSONObject? = prefs(ctx).getString("pairing", null)?.let { runCatching { JSONObject(it) }.getOrNull() }

  /** This watch's key: made once, kept in the app's private storage. */
  private fun secret(ctx: Context): ByteArray = prefs(ctx).getString("key", null)?.let(::unhex) ?: ByteArray(32).also { rnd.nextBytes(it); prefs(ctx).edit().putString("key", hex(it)).apply() }
  private fun pub(raw: ByteArray) = KeyFactory.getInstance("X25519").generatePublic(X509EncodedKeySpec(X509 + raw))
  /** The public half of the raw secret: the key agreement with the curve's base point (u = 9) is the scalar multiple that makes it. */
  private fun myPub(ctx: Context): ByteArray {
    val priv = KeyFactory.getInstance("X25519").generatePrivate(PKCS8EncodedKeySpec(P8 + secret(ctx)))
    return KeyAgreement.getInstance("X25519").run { init(priv); doPhase(pub(ByteArray(32).also { it[0] = 9 }), true); generateSecret() }
  }

  /** The pairing request for the phone: this watch's public key. */
  fun request(ctx: Context): JSONObject = JSONObject().put("v", 1).put("t", "pair").put("pub", hex(myPub(ctx)))

  /**
   * Sends what is queued (ADR 0074): each app with a change not yet sent (the runtime keeps the list in this app's files, so it survives a restart and a watch never paired). The data goes out as a
   * `sync` letter on the phone link (live, when a phone is connected) and sealed through the relay when paired; an app is cleared when either took it. The data is whole, so a newer letter replaces an older.
   */
  fun flush(ctx: Context) {
    Thread { flushing.run {
      runCatching {
        val list = JSONArray(Watch.call(ctx, "pending").ifEmpty { "[]" })
        for (i in 0 until list.length()) {
          val app = list.getJSONArray(i).getString(0); val n = list.getJSONArray(i).getInt(1)
          val o = runCatching { JSONObject(Watch.call(ctx, "syncOut", app, n.toString())) }.getOrNull() ?: continue
          val letters = o.optJSONArray("letters")?.let { a -> (0 until a.length()).map { a.getString(it) } }.orEmpty()
          var took = o.optBoolean("done") // unknown app: nothing to send
          if (o.optBoolean("big")) { // data too big for one letter: parts, by the relay only; the phone's ack clears it, and a drop is resent next round
            val p = pairing(ctx)?.takeIf { able }
            if (p != null) { for (l in letters) if (!post(ctx, p, l)) break } else Watch.call(ctx, "idle", app)
          } else letters.firstOrNull()?.let { letter ->
            val nodes = runCatching { Tasks.await(Wearable.getNodeClient(ctx).connectedNodes, 8, TimeUnit.SECONDS) }.getOrDefault(emptyList())
            for (node in nodes) if (runCatching { Tasks.await(Wearable.getMessageClient(ctx).sendRequest(node.id, "/utopia/watch/in", letter.toByteArray()), 8, TimeUnit.SECONDS) }.isSuccess) took = true // the phone answers once it has the letter
            pairing(ctx)?.takeIf { able }?.let { if (post(ctx, it, letter)) took = true }
          }
          if (took) Watch.call(ctx, "sent", app, n.toString())
        }
      }
    } }.start()
  }
  private val flushing = Rounds()

  /** The phone's copy of an app's data (a `sync` letter's text, from the Data Layer or the mailbox): joined into this watch's, never over it. */
  fun joined(ctx: Context, letter: String) {
    val o = runCatching { JSONObject(letter) }.getOrNull() ?: return
    if (o.optString("t") == "sync" && o.has("app") && o.has("data")) Watch.mergeIn(ctx, o.getString("app"), o.getString("data"))
  }

  /** The room the phone says it holds, "" for none. Another than the pairing's: this phone took an older one's place and sends no newer apps. Nothing is deleted. */
  fun heard(ctx: Context, json: String) { runCatching { JSONObject(json).getString("room") }.getOrNull()?.let { prefs(ctx).edit().putString("phone", it).apply() } }
  fun fed(ctx: Context): Boolean = pairing(ctx)?.optString("room")?.let { it == prefs(ctx).getString("phone", it) } ?: false

  fun keep(ctx: Context, json: String) {
    val o = runCatching { JSONObject(json) }.getOrNull() ?: return
    if (!o.has("relay") || !newPairing(json, prefs(ctx).getString("pairing", null), prefs(ctx).getString("ended", null))) return
    if (!o.optString("relay").startsWith("https://") || o.optString("room").isEmpty()) { Phone.say(ctx, "Needs an https relay"); return }
    prefs(ctx).edit().putString("pairing", json).putInt("after", 0).apply()
    Phone.say(ctx, "Works without your phone")
    sync(ctx)
    flush(ctx) // what was changed while unpaired goes now
  }

  /** Ends the pairing here, for good (`ended`), and tells the phone, near or through the relay. */
  fun unpair(ctx: Context) {
    val p = pairing(ctx) ?: return
    val end = JSONObject().put("v", 1).put("t", "unpair").put("room", p.getString("room"))
    val left = pending(ctx).let { q -> q.keys().asSequence().sorted().map { q.getString(it) }.toList() }
    prefs(ctx).edit().putString("ended", prefs(ctx).getString("pairing", null)).remove("pairing").remove("pending").apply()
    Phone.again(ctx, left)
    Phone.tell(ctx, end)
    Thread { post(ctx, p, end.toString()) }.start()
  }

  private fun hkdf(shared: ByteArray, salt: ByteArray): SecretKeySpec {
    val prk = Mac.getInstance("HmacSHA256").run { init(SecretKeySpec(salt, "HmacSHA256")); doFinal(shared) }
    return SecretKeySpec(Mac.getInstance("HmacSHA256").run { init(SecretKeySpec(prk, "HmacSHA256")); doFinal(INFO + byteArrayOf(1)) }, "AES")
  }

  private fun open(ctx: Context, b: ByteArray, aad: String): ByteArray {
    val epk = b.copyOfRange(0, 32)
    val nonce = b.copyOfRange(32, 44)
    val rest = b.copyOfRange(44, b.size)
    val priv = KeyFactory.getInstance("X25519").generatePrivate(PKCS8EncodedKeySpec(P8 + secret(ctx)))
    val shared = KeyAgreement.getInstance("X25519").run { init(priv); doPhase(pub(epk), true); generateSecret() }
    return Cipher.getInstance("AES/GCM/NoPadding").run { init(Cipher.DECRYPT_MODE, hkdf(shared, epk + myPub(ctx)), GCMParameterSpec(128, nonce)); updateAAD(aad.toByteArray()); doFinal(rest) }
  }

  private fun seal(plain: ByteArray, to: ByteArray, aad: String): ByteArray {
    val e = KeyPairGenerator.getInstance("X25519").generateKeyPair()
    val epk = e.public.encoded.copyOfRange(e.public.encoded.size - 32, e.public.encoded.size)
    val shared = KeyAgreement.getInstance("X25519").run { init(e.private); doPhase(pub(to), true); generateSecret() }
    val nonce = ByteArray(12).also { rnd.nextBytes(it) }
    return epk + nonce + Cipher.getInstance("AES/GCM/NoPadding").run { init(Cipher.ENCRYPT_MODE, hkdf(shared, epk + to), GCMParameterSpec(128, nonce)); updateAAD(aad.toByteArray()); doFinal(plain) }
  }

  private fun call(p: JSONObject, method: String, path: String, body: String? = null): String? = runCatching {
    val c = URL("${p.getString("relay")}/signal/${p.getString("room")}$path").openConnection() as HttpURLConnection
    c.requestMethod = method; c.connectTimeout = 15_000; c.readTimeout = 20_000
    if (body != null) { c.doOutput = true; c.setRequestProperty("content-type", "application/json"); c.outputStream.use { it.write(body.toByteArray()) } }
    if (c.responseCode == 200) c.inputStream.bufferedReader().readText() else null
  }.getOrNull()

  private fun post(ctx: Context, p: JSONObject, ask: String): Boolean {
    val tag = hex(Mac.getInstance("HmacSHA256").run { init(SecretKeySpec(unhex(p.getString("mac")), "HmacSHA256")); doFinal(ask.toByteArray()) })
    val blob = hex(seal(JSONObject().put("ask", ask).put("mac", tag).toString().toByteArray(), unhex(p.getString("phone")), "watch:ask"))
    call(p, "PUT", "")
    return call(p, "POST", "/h", JSONObject().put("from", p.getString("box")).put("blob", blob).toString()) != null
  }

  private fun pending(ctx: Context) = JSONObject(prefs(ctx).getString("pending", "{}") ?: "{}")

  /** An ask for the phone, sealed into its mailbox and kept until an answer comes. */
  fun send(ctx: Context, id: String, json: String) {
    prefs(ctx).edit().putString("pending", pending(ctx).put(id, json).toString()).apply()
    pairing(ctx)?.let { p -> Thread { post(ctx, p, json) }.start() }
  }

  /** Once: reads what the phone left (the newest glance, answers to asks) and sends the asks still unanswered. A no-op with no pairing or no X25519. */
  fun sync(ctx: Context) {
    val p = pairing(ctx)?.takeIf { able } ?: return
    Thread {
      runCatching {
        val after = prefs(ctx).getInt("after", 0)
        val msgs = call(p, "GET", "/${p.getString("box")}?after=$after&wait=0")?.let { JSONObject(it).getJSONArray("msgs") } ?: return@runCatching call(p, "PUT", "")
        var glance: String? = null; var top = after
        for (i in 0 until msgs.length()) {
          val m = msgs.getJSONObject(i); top = maxOf(top, m.getInt("n"))
          val text = runCatching { JSONObject("{\"v\":" + String(open(ctx, unhex(m.getString("blob")), "watch:${p.getString("box")}")) + "}").getString("v") }.getOrNull() ?: continue
          val j = runCatching { JSONObject(text) }.getOrNull() ?: continue
          if (j.optString("t") == "glance") glance = text
          if (j.optString("t") == "sync") joined(ctx, text)
          if (j.optString("t") in listOf("app", "data", "ack")) { // an app or an app's data in parts, or the phone's ack
            val r = runCatching { JSONObject(Watch.call(ctx, "receive", text)) }.getOrNull() ?: JSONObject()
            r.optString("ack").takeIf { it.isNotEmpty() }?.let { post(ctx, p, it) }
            r.optString("data").takeIf { it.isNotEmpty() }?.let { id -> Watch.call(ctx, "held", id).takeIf { it.isNotEmpty() }?.let { d -> Watch.mergeIn(ctx, id, d) } }
          }
          if (j.optString("t") == "done") { Phone.answered(ctx, j.optString("id")); prefs(ctx).edit().putString("pending", pending(ctx).also { it.remove(j.optString("id")) }.toString()).apply(); if (j.optString("text").isNotEmpty()) Phone.say(ctx, j.optString("text")); Ops.haptic(ctx, true) }
        }
        prefs(ctx).edit().putInt("after", if (msgs.length() == 0) 0 else top).apply() // none left: from the start, as a room made anew numbers from 1
        glance?.let { Phone.keep(ctx, it) }
        pending(ctx).let { q -> q.keys().forEach { post(ctx, p, q.getString(it)) } }
        flush(ctx)
      }
    }.start()
  }
}
