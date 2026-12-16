// Non-camera smoke for modules/utopia-ar/android (NA, ADR 0072): scene parsing, spatial-audio maths, physics and the room-frame store, on a plain JVM (smoke/run-android.sh).
// ARCore sessions, MediaPlayer and SceneView need a device or emulator with a camera and speakers: they are named in the report as the real-device part.
import expo.modules.utopiaar.*
import java.io.File
import kotlin.math.abs

var failures = 0
fun check(ok: Boolean, what: String) { println((if (ok) "ok   " else "FAIL ") + what); if (!ok) failures++ }
fun near(a: Float, b: Float, e: Float = 0.001f) = abs(a - b) < e

fun main(args: Array<String>) {
  val json = File(args[0]).readText()
  // 1. scene parsing: the JSON the JS adapter writes (test/scene.test.ts keeps the fixture equal to it)
  val scene = ArScene.parse(json) ?: run { println("FAIL parse scene"); System.exit(1); return }
  check(scene.audio.size == 1 && scene.audio[0].anchor == "image:board" && scene.audio[0].loop && scene.audio[0].maxDistance == 8f, "scene: audio source decoded with its anchor, loop, maxDistance")
  check(scene.bodies.size == 1 && scene.bodies[0].body == "dynamic" && scene.bodies[0].mass == 2f && scene.bodies[0].shape == "sphere", "scene: physics body decoded")
  check(scene.persist == ScenePersist("echo", "workspace"), "scene: persist key and scope decoded")
  check(ArScene.parse("not json") == null && ArScene.parse("{}") == ArScene.EMPTY, "scene: junk is null, {} is empty")
  println("summary " + scene.summary())
  check(scene.summary() == "{\"audio\":1,\"bodies\":1,\"persist\":{\"key\":\"echo\",\"scope\":\"workspace\"}}", "scene: summary matches the iOS one")

  // 2. spatial audio maths: same numbers as packages/scene audioSources
  val s = scene.audio[0]
  check(near(ArAudioMix.gain(s, 0.5f), 1f) && near(ArAudioMix.gain(s, 3f), 1f / 3) && ArAudioMix.gain(s, 9f) == 0f, "audio: inverse-distance gain (1 within ref, 1/3 at 3 m, 0 past max)")
  check(ArAudioMix.gain(s.copy(spatial = false, volume = 0.5f), 100f) == 0.5f, "audio: a non-spatial source is its volume at any distance")
  val board = ArAudioMix.IDENTITY.copyOf().also { it[12] = 2f } // the picture 2 m to the right
  val at = ArAudioMix.world(s, mapOf("image:board" to board))
  check(near(at[0], 2f) && near(at[1], 0.2f) && near(at[2], 0f), "audio: source follows its anchor to world (2, 0.2, 0)")
  val listener = floatArrayOf(0f, 0f, 0f); val right = floatArrayOf(1f, 0f, 0f)
  check(near(ArAudioMix.pan(at, listener, right), 0.995f, 0.01f), "audio: a sound to the right pans right")
  check(near(ArAudioMix.pan(floatArrayOf(-3f, 0f, 0f), listener, right), -1f) && ArAudioMix.pan(listener, listener, right) == 0f, "audio: left is -1, on the listener is centred")
  val (l, r) = ArAudioMix.stereo(1f, 0f)
  check(near(l, r) && near(l * l + r * r, 1f), "audio: equal power at the centre")
  val (l2, r2) = ArAudioMix.stereo(0.5f, 1f)
  check(near(l2, 0f) && near(r2, 0.5f), "audio: hard right is all right")
  check(near(ArAudioMix.gain(s, ArAudioMix.distance(at, listener)), 1f / (1f + 1.0099f), 0.002f), "audio: level at 2.01 m")

  // 3. physics: a ball dropped from 1 m on the anchor's level, then on a 0.1 m-high static box
  val ball = scene.bodies[0].copy(position = floatArrayOf(0f, 1f, 0f), restitution = 0.5f)
  val world = ArPhysics(listOf(ball))
  var top = 1f; var bounced = false; var lastVy = 0f
  repeat(600) { world.step(1f / 60); val f = world.falling[0]; top = minOf(top, f.pos[1]); if (lastVy < 0f && f.vy > 0f) bounced = true; lastVy = f.vy }
  check(near(top, 0.05f, 0.002f), "physics: lands on the anchor's level (centre at its radius, ${"%.3f".format(top)})")
  check(bounced && world.falling[0].resting && near(world.falling[0].pos[1], 0.05f, 0.002f), "physics: bounces, then rests")
  val table = SceneBody("table", null, "static", "box", 0f, 0.3f, 0.5f, floatArrayOf(0f, 0.25f, 0f), floatArrayOf(1f, 0.5f, 1f))
  val onTable = ArPhysics(listOf(table, ball)); repeat(600) { onTable.step(1f / 60) }
  check(near(onTable.falling[0].pos[1], 0.55f, 0.002f), "physics: rests on a static body's top (0.5 + radius)")
  val off = ArPhysics(listOf(table, ball.copy(position = floatArrayOf(3f, 1f, 0f)))); repeat(600) { off.step(1f / 60) }
  check(near(off.falling[0].pos[1], 0.05f, 0.002f), "physics: beside the table it falls to the floor")
  val stalled = ArPhysics(listOf(table, ball)); stalled.step(5f)
  check(stalled.falling[0].pos[1] > 0.9f, "physics: a stalled frame is capped (no falling through)")

  // 4. room-frame store keyed by persist {key, scope}
  val dir = File(System.getProperty("java.io.tmpdir"), "utopia-ar-smoke-" + System.nanoTime()); val st = ArWorldStore(dir)
  check(st.clean("../../etc/pass wd") == "______etc_pass_wd" && st.clean("") == "_", "store: a key can't escape its folder")
  check(st.file("echo", "workspace").path.endsWith("/workspace/echo.world") && st.file("echo", "device").path.endsWith("/device/echo.world"), "store: scope picks the folder, key the file")
  check(st.load("echo", "device") == null, "store: nothing saved yet")
  val frame = ArWorldFrame("board", floatArrayOf(0.5f, -1f, 2f, 0f, 0.7071f, 0f, 0.7071f))
  st.save(frame, "echo", "device")
  val back = st.load("echo", "device")
  check(back != null && back.reference == "board" && back.offset.contentEquals(frame.offset) && st.load("echo", "workspace") == null, "store: the frame restores equal, under its own scope only")
  st.save(ArWorldFrame(null, ArWorldFrame.ORIGIN), "echo", "device")
  check(st.load("echo", "device")?.reference == null, "store: saving again replaces (no reference: the session's own origin)")
  check(ArWorldFrame.decode("garbage") == null && ArWorldFrame.decode("utopia-ar-world 1\nx\n1 2") == null, "store: a damaged file doesn't restore")
  st.remove("echo", "device"); check(st.load("echo", "device") == null, "store: removed")
  dir.deleteRecursively()

  println(if (failures == 0) "ALL OK" else "$failures FAILED")
  System.exit(if (failures == 0) 0 else 1)
}
