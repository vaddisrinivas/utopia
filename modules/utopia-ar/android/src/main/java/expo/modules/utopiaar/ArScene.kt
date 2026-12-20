package expo.modules.utopiaar

import org.json.JSONArray
import org.json.JSONObject

/**
 * What the native view reads from a scene (packages/scene/native.ts `arScene`, the view's `scene` JSON string): sound sources, physics bodies, what to persist.
 * Positions are metres relative to `anchor`: "image:<id>" (the tracked picture), "plane" (where the person tapped), "world" or null (the session's origin).
 * No Android types here beyond org.json, so smoke/android can run it on a plain JVM.
 */
data class SceneAudio(val id: String, val anchor: String?, val uri: String, val position: FloatArray, val spatial: Boolean, val loop: Boolean, val volume: Float, val refDistance: Float, val maxDistance: Float, val rolloff: Float)
data class SceneBody(val id: String, val anchor: String?, val body: String, val shape: String, val mass: Float, val restitution: Float, val friction: Float, val position: FloatArray, val size: FloatArray)
data class ScenePersist(val key: String, val scope: String)
data class ArScene(val audio: List<SceneAudio> = emptyList(), val bodies: List<SceneBody> = emptyList(), val persist: ScenePersist? = null, val gravity: Float = -9.81f) {
  /** Counts, for a check that both sides read the same scene (same JSON as ios: sorted keys). */
  fun summary() = "{\"audio\":${audio.size},\"bodies\":${bodies.size}" + (persist?.let { ",\"persist\":{\"key\":${JSONObject.quote(it.key)},\"scope\":${JSONObject.quote(it.scope)}}" } ?: "") + "}"

  companion object {
    val EMPTY = ArScene()
    private fun JSONArray.floats() = FloatArray(length()) { getDouble(it).toFloat() }
    private fun JSONObject.anchor() = if (has("anchor") && !isNull("anchor")) getString("anchor") else null

    /** null when `json` isn't a scene string; a part that is missing is empty. */
    fun parse(json: String): ArScene? = try {
      val o = JSONObject(json)
      ArScene(
        audio = o.optJSONArray("audio")?.let { a -> (0 until a.length()).map { a.getJSONObject(it) }.map { s ->
          SceneAudio(s.getString("id"), s.anchor(), s.getString("uri"), s.getJSONArray("position").floats(), s.optBoolean("spatial", true), s.optBoolean("loop", false), s.optDouble("volume", 1.0).toFloat(),
            s.optDouble("refDistance", 1.0).toFloat(), s.optDouble("maxDistance", 20.0).toFloat(), s.optDouble("rolloff", 1.0).toFloat())
        } } ?: emptyList(),
        bodies = o.optJSONArray("bodies")?.let { a -> (0 until a.length()).map { a.getJSONObject(it) }.map { b ->
          SceneBody(b.getString("id"), b.anchor(), b.getString("body"), b.optString("shape", "box"), b.optDouble("mass", 0.0).toFloat(), b.optDouble("restitution", 0.3).toFloat(),
            b.optDouble("friction", 0.5).toFloat(), b.getJSONArray("position").floats(), b.getJSONArray("size").floats())
        } } ?: emptyList(),
        persist = o.optJSONObject("persist")?.let { ScenePersist(it.getString("key"), it.optString("scope", "device")) },
        gravity = o.optJSONArray("gravity")?.let { it.getDouble(1).toFloat() } ?: -9.81f,
      )
    } catch (e: Exception) { null }
  }
}
