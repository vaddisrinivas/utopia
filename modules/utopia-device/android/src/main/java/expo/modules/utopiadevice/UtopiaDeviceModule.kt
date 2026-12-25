package expo.modules.utopiadevice

import android.content.ActivityNotFoundException
import android.content.Intent
import android.net.Uri
import androidx.core.content.FileProvider
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File

/** Alarms.kt, Decode.kt and the phone's viewer for a document, to JS (packages/native/deviceModule.ts). */
class UtopiaDeviceModule : Module() {
  private val context get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()
  private fun fileOf(uri: String) = File(Uri.parse(uri).path ?: "").takeIf { uri.startsWith("file:") && it.isFile } ?: throw IllegalArgumentException("That file isn't on this device")

  /** Which workspaces' groups this phone has asked (packages/native/asked.ts, ADR 0172): one empty file each, where no backup looks and the system never empties. */
  private val asked get() = File(context.noBackupFilesDir, "utopia-asked")

  override fun definition() = ModuleDefinition {
    Name("UtopiaDevice")

    Function("alarms") { if (Alarms.allowed(context)) "alarm" else "denied" }
    AsyncFunction("alarmSet") { id: String, at: Double, title: String, weekdays: List<Int> -> Alarms.set(context, id, at.toLong(), title, weekdays) }
    AsyncFunction("alarmCancel") { id: String -> Alarms.cancel(context, id) }
    AsyncFunction("alarmName") { id: String, title: String -> Alarms.name(context, id, title) }
    AsyncFunction("alarmIds") { Alarms.ids(context) }

    Function("asked") { ws: String -> File(asked, "ws-$ws").isFile }
    Function("setAsked") { ws: String ->
      asked.mkdirs()
      File(asked, "ws-$ws").createNewFile()
      Unit
    }
    Function("wipe") { if (asked.deleteRecursively()) 0 else 1 }

    AsyncFunction("preview") { uri: String, mime: String? ->
      val shared = FileProvider.getUriForFile(context, "${context.packageName}.FileSystemFileProvider", fileOf(uri)) // expo-file-system's: the app's own files, read only
      val view = Intent(Intent.ACTION_VIEW).setDataAndType(shared, mime ?: "*/*").addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
      try { context.startActivity(view) } catch (e: ActivityNotFoundException) { throw IllegalStateException("No app on this phone opens that kind of file") }
    }

    AsyncFunction("decodeAudio") { uri: String ->
      val out = File.createTempFile("transcribe", ".pcm", context.cacheDir)
      mapOf("sampleRate" to Decode.toPcm(fileOf(uri).path, out), "uri" to Uri.fromFile(out).toString())
    }
  }
}
