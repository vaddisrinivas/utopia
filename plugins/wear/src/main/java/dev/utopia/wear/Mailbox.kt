package dev.utopia.wear

import android.content.Context
import android.os.Build
import java.net.HttpURLConnection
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
import org.json.JSONObject

/**
 * The watch on its own (docs/decisions/0057-the-watch-on-its-own.md; the phone end is src/shell/watchmail.ts): with the phone out of reach, a watch with its own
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

  fun keep(ctx: Context, json: String) {
    val o = runCatching { JSONObject(json) }.getOrNull() ?: return
    if (!o.optString("relay").startsWith("https://") || o.optString("room").isEmpty()) { Phone.say(ctx, "Needs an https relay"); return }
    prefs(ctx).edit().putString("pairing", json).putInt("after", 0).apply()
    Phone.say(ctx, "Works without your phone")
    sync(ctx)
  }

  fun unpair(ctx: Context) = prefs(ctx).edit().remove("pairing").apply()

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

  private fun post(ctx: Context, p: JSONObject, ask: String) {
    val tag = hex(Mac.getInstance("HmacSHA256").run { init(SecretKeySpec(unhex(p.getString("mac")), "HmacSHA256")); doFinal(ask.toByteArray()) })
    val blob = hex(seal(JSONObject().put("ask", ask).put("mac", tag).toString().toByteArray(), unhex(p.getString("phone")), "watch:ask"))
    call(p, "PUT", ""); call(p, "POST", "/h", JSONObject().put("from", p.getString("box")).put("blob", blob).toString())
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
          if (j.optString("t") == "done") { prefs(ctx).edit().putString("pending", pending(ctx).also { it.remove(j.optString("id")) }.toString()).apply(); Phone.say(ctx, j.optString("text")); Ops.haptic(ctx, true) }
        }
        prefs(ctx).edit().putInt("after", top).apply()
        glance?.let { Phone.keep(ctx, it) }
        pending(ctx).let { q -> q.keys().forEach { post(ctx, p, q.getString(it)) } }
      }
    }.start()
  }
}
