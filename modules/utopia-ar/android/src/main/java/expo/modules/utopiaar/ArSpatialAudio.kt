package expo.modules.utopiaar

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioManager
import android.media.MediaPlayer
import android.os.Build
import org.json.JSONObject

/**
 * Sound sources placed in the room: one MediaPlayer per source, level by the scene's distance model and pan by direction (ArAudioMix), re-set each frame from the camera and the anchors.
 * Attributes are GAME with spatialization left to the system (Android 12L+ Spatializer), so on a device and headphones that spatialize, the system's own head-tracked output applies on top;
 * elsewhere this is distance and left/right, which is what Echo needs to find a sound. Sources whose file can't be opened are skipped by id.
 */
class ArSpatialAudio(private val context: Context) {
  private val players = HashMap<String, MediaPlayer>()
  private val sources = HashMap<String, SceneAudio>()
  val skipped = ArrayList<String>()

  private fun path(uri: String) = if (uri.startsWith("file://")) android.net.Uri.parse(uri).path ?: uri else uri

  fun load(audio: List<SceneAudio>): Int {
    for (s in audio) {
      val attrs = AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_GAME).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
        .also { if (Build.VERSION.SDK_INT >= 32) it.setSpatializationBehavior(AudioAttributes.SPATIALIZATION_BEHAVIOR_AUTO) }.build()
      val p = runCatching { MediaPlayer().apply { setAudioAttributes(attrs); setDataSource(path(s.uri)); isLooping = s.loop; prepare() } }.getOrNull()
      if (p == null) { skipped.add(s.id); continue }
      p.setVolume(s.volume, s.volume)
      players[s.id] = p; sources[s.id] = s
    }
    return players.size
  }

  fun start() { for (p in players.values) runCatching { p.start() } }

  private var paused = emptyList<MediaPlayer>()

  /** Silent while the app is out of sight; resume() restarts only what pause() stopped (a finished one-shot stays finished). */
  fun pause() { val now = players.values.filter { runCatching { it.isPlaying }.getOrDefault(false) }; now.forEach { runCatching { it.pause() } }; paused = paused + now }

  fun resume() { paused.forEach { runCatching { it.start() } }; paused = emptyList() }

  /** `listener` and `right`: the camera's position and right axis in world; `anchors`: anchor label to world matrix (column-major). */
  fun update(listener: FloatArray, right: FloatArray, anchors: Map<String, FloatArray>) {
    for ((id, s) in sources) {
      val p = players[id] ?: continue
      val at = ArAudioMix.world(s, anchors)
      val gain = ArAudioMix.gain(s, ArAudioMix.distance(at, listener))
      val (l, r) = if (s.spatial) ArAudioMix.stereo(gain, ArAudioMix.pan(at, listener, right)) else Pair(gain, gain)
      runCatching { p.setVolume(l, r) }
    }
  }

  fun stop() {
    for (p in players.values) runCatching { p.stop(); p.release() }
    players.clear(); sources.clear(); paused = emptyList()
  }

  /** What the graph holds, for a check without a speaker: sources wired, skipped ids, and whether the system spatializer is there and on. */
  fun summary(): String {
    val sp = if (Build.VERSION.SDK_INT >= 32) (context.getSystemService(Context.AUDIO_SERVICE) as? AudioManager)?.spatializer else null
    return JSONObject().put("sources", players.size).put("skipped", org.json.JSONArray(skipped.sorted())).put("spatializer", sp != null).put("spatializerOn", sp?.isEnabled ?: false).toString()
  }
}
