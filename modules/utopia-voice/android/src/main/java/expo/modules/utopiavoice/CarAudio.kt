package expo.modules.utopiavoice

import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.media.MediaPlayer
import android.net.Uri
import android.os.Bundle
import android.support.v4.media.MediaBrowserCompat
import android.support.v4.media.MediaDescriptionCompat
import android.support.v4.media.MediaMetadataCompat
import android.support.v4.media.session.MediaSessionCompat
import android.support.v4.media.session.PlaybackStateCompat
import androidx.media.MediaBrowserServiceCompat

/**
 * Android Auto and Android Automotive's media screen (ADR 0035): every audio link any app's lists hold (the glance's `media`, packages/device/glance.ts),
 * browsable and playable from the car. A media browser service and a session, as the platform asks of media apps; the car draws the screens,
 * so a driver only gets what it allows. Audio is the one thing that may play while driving.
 */
class UtopiaMedia : MediaBrowserServiceCompat() {
  private lateinit var session: MediaSessionCompat
  private var player: MediaPlayer? = null
  private val audio by lazy { getSystemService(AudioManager::class.java) }
  private val focus = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
    .setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_MUSIC).build())
    .setOnAudioFocusChangeListener { if (it == AudioManager.AUDIOFOCUS_LOSS) stop() }.build()
  private val changed: () -> Unit = { notifyChildrenChanged(ROOT) }

  override fun onCreate() {
    super.onCreate()
    session = MediaSessionCompat(this, "Utopia").apply {
      setCallback(object : MediaSessionCompat.Callback() {
        override fun onPlayFromMediaId(id: String, extras: Bundle?) = play(id)
        override fun onPlay() { player?.start(); state(PlaybackStateCompat.STATE_PLAYING) }
        override fun onPause() { player?.pause(); state(PlaybackStateCompat.STATE_PAUSED) }
        override fun onStop() = stop()
      })
      isActive = true
    }
    sessionToken = session.sessionToken
    Glance.onChange(changed)
  }

  override fun onGetRoot(pkg: String, uid: Int, hints: Bundle?) = BrowserRoot(ROOT, null)

  private fun tracks() = Glance.read(this).optJSONArray("media")?.let { a -> (0 until a.length()).map { a.getJSONObject(it) } }.orEmpty()

  override fun onLoadChildren(parentId: String, result: Result<MutableList<MediaBrowserCompat.MediaItem>>) {
    result.sendResult(tracks().map { m ->
      MediaBrowserCompat.MediaItem(MediaDescriptionCompat.Builder().setMediaId(m.getString("url")).setTitle(m.optString("title")).setSubtitle(m.optString("app"))
        .setMediaUri(Uri.parse(m.getString("url"))).build(), MediaBrowserCompat.MediaItem.FLAG_PLAYABLE)
    }.toMutableList())
  }

  private fun play(url: String) {
    if (audio.requestAudioFocus(focus) != AudioManager.AUDIOFOCUS_REQUEST_GRANTED) return
    player?.release()
    state(PlaybackStateCompat.STATE_BUFFERING)
    player = MediaPlayer().apply {
      setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_MUSIC).build())
      setOnPreparedListener { it.start(); state(PlaybackStateCompat.STATE_PLAYING) }
      setOnCompletionListener { stop() }
      setOnErrorListener { _, _, _ -> stop(); true }
      setDataSource(url)
      prepareAsync()
    }
    session.setMetadata(MediaMetadataCompat.Builder().putString(MediaMetadataCompat.METADATA_KEY_TITLE, tracks().firstOrNull { it.optString("url") == url }?.optString("title") ?: url).build())
  }

  private fun stop() {
    player?.release(); player = null
    audio.abandonAudioFocusRequest(focus)
    state(PlaybackStateCompat.STATE_STOPPED)
  }

  private fun state(s: Int) = session.setPlaybackState(PlaybackStateCompat.Builder()
    .setActions(PlaybackStateCompat.ACTION_PLAY or PlaybackStateCompat.ACTION_PAUSE or PlaybackStateCompat.ACTION_STOP or PlaybackStateCompat.ACTION_PLAY_FROM_MEDIA_ID)
    .setState(s, PlaybackStateCompat.PLAYBACK_POSITION_UNKNOWN, 1f).build())

  override fun onDestroy() { Glance.off(changed); stop(); session.release(); super.onDestroy() }

  private companion object { const val ROOT = "utopia" }
}
