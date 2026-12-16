package expo.modules.utopiaar

import kotlin.math.abs

/**
 * Physics for the scene's hints, built in (no engine, no dependency): what is `dynamic` falls under gravity and bounces by its `restitution` on the highest `static` body below it, or on the
 * anchor's level (y = 0). Vertical only: no sideways collisions or friction (a real engine would be a dependency; stop and name it when a game needs more). Pure maths; the view moves the node.
 */
class ArPhysics(bodies: List<SceneBody>, private val gravity: Float = -9.81f) {
  class Falling(val body: SceneBody) { val pos = body.position.copyOf(); var vy = 0f; var resting = false }
  val falling = bodies.filter { it.body == "dynamic" }.map { Falling(it) }
  private val solid = bodies.filter { it.body == "static" }

  /** Height of the highest static surface under (x, z), or 0. */
  fun floorAt(x: Float, z: Float): Float {
    var top = 0f
    for (s in solid) if (abs(x - s.position[0]) <= s.size[0] / 2 && abs(z - s.position[2]) <= s.size[2] / 2) top = maxOf(top, s.position[1] + s.size[1] / 2)
    return top
  }

  /** Advances every falling body by `dt` seconds (capped at 50 ms: a stalled frame must not let anything fall through). */
  fun step(dt: Float) {
    val t = dt.coerceIn(0f, 0.05f)
    for (f in falling) {
      if (f.resting) continue
      val half = f.body.size[1] / 2
      f.vy += gravity * t
      f.pos[1] += f.vy * t
      val floor = floorAt(f.pos[0], f.pos[2]) + half
      if (f.pos[1] <= floor) {
        f.pos[1] = floor
        if (abs(f.vy) < 0.3f) { f.vy = 0f; f.resting = true } else f.vy = -f.vy * f.body.restitution
      }
    }
  }
}
