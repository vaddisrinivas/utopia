package expo.modules.utopiaar

import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.max
import kotlin.math.sin
import kotlin.math.sqrt

/**
 * The numbers behind spatial sound on Android: the scene's own inverse-distance level (packages/scene/audio.ts, so a scene sounds alike everywhere) and an equal-power left/right pan from
 * where the source is to the listener's right. Pure maths over column-major 4x4 matrices (ARCore's Pose.toMatrix), so it runs anywhere.
 */
object ArAudioMix {
  fun gain(s: SceneAudio, distance: Float): Float =
    if (!s.spatial) s.volume else if (distance > s.maxDistance) 0f else s.volume * (s.refDistance / (s.refDistance + s.rolloff * (max(distance, s.refDistance) - s.refDistance)))

  /** World position of `s`: its anchor's matrix (identity when the anchor is unknown) applied to its local position. */
  fun world(s: SceneAudio, anchors: Map<String, FloatArray>): FloatArray {
    val m = s.anchor?.let { anchors[it] } ?: IDENTITY
    val x = s.position[0]; val y = s.position[1]; val z = s.position[2]
    return floatArrayOf(m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14])
  }

  fun distance(a: FloatArray, b: FloatArray): Float { val dx = a[0] - b[0]; val dy = a[1] - b[1]; val dz = a[2] - b[2]; return sqrt(dx * dx + dy * dy + dz * dz) }

  /** -1 hard left … 1 hard right: the direction to the source against the listener's right axis; 0 when the source is on the listener. */
  fun pan(source: FloatArray, listener: FloatArray, right: FloatArray): Float {
    val dx = source[0] - listener[0]; val dy = source[1] - listener[1]; val dz = source[2] - listener[2]
    val d = sqrt(dx * dx + dy * dy + dz * dz)
    if (d < 1e-6f) return 0f
    return ((dx * right[0] + dy * right[1] + dz * right[2]) / d).coerceIn(-1f, 1f)
  }

  /** Left and right levels for MediaPlayer.setVolume: equal power, so a centred sound is not louder or quieter than a panned one. */
  fun stereo(gain: Float, pan: Float): Pair<Float, Float> {
    val a = ((pan + 1f) * PI.toFloat() / 4f)
    return Pair(gain * cos(a), gain * sin(a))
  }

  val IDENTITY = floatArrayOf(1f, 0f, 0f, 0f, 0f, 1f, 0f, 0f, 0f, 0f, 1f, 0f, 0f, 0f, 0f, 1f)
}
