package expo.modules.utopiaar

import java.io.File

/**
 * Where the room's frame is kept between sessions, keyed by the scene's `persist {key, scope}`. ARCore has no local world map (Cloud Anchors and the Geospatial API need Google's service and a key),
 * so the frame is the one thing that can be restored without a network: where the session's origin sits relative to a reference picture (`reference`, the image anchor's id, `offset` as
 * x y z qx qy qz qw). Next session, when that picture is tracked again, the origin goes back to picture * offset and every pin with it. With no picture in sight at save time `reference` is
 * null and the origin is simply the new session's: right only if the person starts where and facing the way they did before.
 */
data class ArWorldFrame(val reference: String?, val offset: FloatArray) {
  fun encode() = "utopia-ar-world 1\n${reference ?: "-"}\n${offset.joinToString(" ")}\n"

  companion object {
    val ORIGIN = floatArrayOf(0f, 0f, 0f, 0f, 0f, 0f, 1f)
    fun decode(text: String): ArWorldFrame? {
      val l = text.lines()
      if (l.size < 3 || l[0] != "utopia-ar-world 1") return null
      val v = l[2].trim().split(" ").mapNotNull { it.toFloatOrNull() }
      return if (v.size == 7) ArWorldFrame(l[1].takeIf { it != "-" }, v.toFloatArray()) else null
    }
  }
}

class ArWorldStore(private val root: File) {
  /** A key is a file name: letters, digits, dash and underscore only, never a path. */
  fun clean(s: String) = s.map { if (it.isLetterOrDigit() || it == '-' || it == '_') it else '_' }.joinToString("").take(80).ifEmpty { "_" }
  fun file(key: String, scope: String) = File(File(root, if (scope == "workspace") "workspace" else "device"), clean(key) + ".world")

  fun save(frame: ArWorldFrame, key: String, scope: String) {
    val f = file(key, scope)
    f.parentFile?.mkdirs()
    val tmp = File(f.path + ".tmp")
    tmp.writeText(frame.encode())
    tmp.renameTo(f) // whole file or the old one
  }
  fun load(key: String, scope: String): ArWorldFrame? = file(key, scope).takeIf { it.exists() }?.let { ArWorldFrame.decode(it.readText()) }
  fun remove(key: String, scope: String) { file(key, scope).delete() }
}
