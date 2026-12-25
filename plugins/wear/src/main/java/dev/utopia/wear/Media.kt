package dev.utopia.wear

import android.content.Context
import android.media.AudioManager
import android.os.Bundle
import android.view.KeyEvent
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.getValue
import androidx.compose.runtime.setValue
import androidx.compose.foundation.clickable
import androidx.compose.ui.Alignment
import androidx.compose.ui.unit.sp
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.compose.foundation.layout.Column
import androidx.wear.compose.material.Button
import androidx.wear.compose.material.MaterialTheme
import androidx.wear.compose.material.Text

/**
 * The now-playing remote: previous, play or pause, next and volume, as the media keys Wear OS sends to whatever is playing, which includes the phone's
 * music and video (the system mirrors the phone's media session to the watch). Nothing is stored or sent anywhere else.
 */
class Media : ComponentActivity() {
  private fun key(code: Int) {
    val am = getSystemService(Context.AUDIO_SERVICE) as AudioManager
    am.dispatchMediaKeyEvent(KeyEvent(KeyEvent.ACTION_DOWN, code)); am.dispatchMediaKeyEvent(KeyEvent(KeyEvent.ACTION_UP, code))
    Ops.haptic(this, true)
  }

  override fun onCreate(state: Bundle?) {
    super.onCreate(state)
    setContent {
      MaterialTheme {
        Column(Modifier.fillMaxSize(), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.Center) {
          Text("Now playing", style = MaterialTheme.typography.caption1)
          Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
            Button(onClick = { key(KeyEvent.KEYCODE_MEDIA_PREVIOUS) }) { Text("⏮") }
            Button(onClick = { key(KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE) }) { Text("⏯") }
            Button(onClick = { key(KeyEvent.KEYCODE_MEDIA_NEXT) }) { Text("⏭") }
          }
          Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Button(onClick = { (getSystemService(Context.AUDIO_SERVICE) as AudioManager).adjustStreamVolume(AudioManager.STREAM_MUSIC, AudioManager.ADJUST_LOWER, AudioManager.FLAG_SHOW_UI) }) { Text("−") }
            Button(onClick = { (getSystemService(Context.AUDIO_SERVICE) as AudioManager).adjustStreamVolume(AudioManager.STREAM_MUSIC, AudioManager.ADJUST_RAISE, AudioManager.FLAG_SHOW_UI) }) { Text("+") }
          }
        }
      }
    }
  }
}

/** A timer whose minutes the rotary bezel sets (RotaryStepper, one minute a click); Start sets it and closes. */
class TimerSet : ComponentActivity() {
  override fun onRequestPermissionsResult(code: Int, perms: Array<String>, results: IntArray) {
    super.onRequestPermissionsResult(code, perms, results)
    finish()
  }

  override fun onCreate(state: Bundle?) {
    super.onCreate(state)
    Ambient.attach(this)
    setContent {
      Ambient.Frame {
        var minutes by androidx.compose.runtime.remember { androidx.compose.runtime.mutableStateOf(5f) }
        RotaryStepper(minutes, 1f, 180f, 1f, { minutes = it }) {
          Column(horizontalAlignment = Alignment.CenterHorizontally) {
            val go = { Ops.timer(this@TimerSet, minutes.toInt()); if (!Ops.askToNotify(this@TimerSet)) finish() }
            Text("${minutes.toInt()} min", style = MaterialTheme.typography.display3, modifier = Modifier.clickable { go() })
            Text("Tap to start", fontSize = 11.sp, color = MaterialTheme.colors.primary, modifier = Modifier.clickable { go() })
          }
        }
      }
    }
  }
}
