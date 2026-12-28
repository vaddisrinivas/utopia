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

  /** Height of the highest static surface under (x, y, z), or 0: a table the thing is under is not its floor. */
  fun floorAt(x: Float, y: Float, z: Float): Float {
    var floor = 0f
    for (s in solid) if (abs(x - s.position[0]) <= s.size[0] / 2 && abs(z - s.position[2]) <= s.size[2] / 2) (s.position[1] + s.size[1] / 2).let { if (it <= y) floor = maxOf(floor, it) }
    return floor
  }

  /** Its file was put in the room (again): it falls from where the scene has it. */
  fun placed(id: String) { falling.firstOrNull { it.body.id == id }?.let { f -> f.body.position.copyInto(f.pos); f.vy = 0f; f.resting = false } }

  /** Advances every falling body that is in the room (`here`) by `dt` seconds (capped at 50 ms: a stalled frame must not let anything fall through). */
  fun step(dt: Float, here: (String) -> Boolean = { true }) {
    val t = dt.coerceIn(0f, 0.05f)
    for (f in falling) {
      if (f.resting || !here(f.body.id)) continue
      val was = f.pos[1]
      val half = f.body.size[1] / 2
      f.vy += gravity * t
      f.pos[1] += f.vy * t
      val floor = floorAt(f.pos[0], was, f.pos[2]) + half
      if (f.pos[1] <= floor) {
        f.pos[1] = floor
        if (abs(f.vy) < 0.3f) { f.vy = 0f; f.resting = true } else f.vy = -f.vy * f.body.restitution
      }
    }
  }
}
