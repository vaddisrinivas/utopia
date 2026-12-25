package expo.modules.utopiavoice

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ApplicationInfo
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
import android.util.Log
import androidx.core.content.ContextCompat
import androidx.media.MediaBrowserServiceCompat
import androidx.media.MediaSessionManager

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
    .setOnAudioFocusChangeListener {
      when (it) {
        AudioManager.AUDIOFOCUS_LOSS -> stop()
        AudioManager.AUDIOFOCUS_LOSS_TRANSIENT -> { val was = wanted; pause(); resume = was } // a call
        AudioManager.AUDIOFOCUS_GAIN -> if (resume) start()
      }
    }.build()
  private val changed: () -> Unit = { notifyChildrenChanged(ROOT) }
  private var closed = false
  private var ready = false // the player is prepared: start() is allowed
  private var wanted = false // playing was asked for, and nothing has paused it since
  private var resume = false // paused for a call or a prompt: carry on when the focus comes back
  private var noisy = false
  private var last: String? = null
  private val unplugged = object : BroadcastReceiver() {
    override fun onReceive(ctx: Context, i: Intent) = pause() // the car or headphones are gone: not on the phone's speaker
  }

  override fun onCreate() {
    super.onCreate()
    session = MediaSessionCompat(this, "Utopia").apply {
      setCallback(object : MediaSessionCompat.Callback() {
        override fun onPlayFromMediaId(id: String, extras: Bundle?) = play(id)
        override fun onPlay() {
          if (player != null) return start()
          val again = last ?: tracks().firstOrNull()?.optString("url")
          if (again == null) state(PlaybackStateCompat.STATE_ERROR) else play(again)
        }
        override fun onPause() = pause()
        override fun onStop() = stop()
      })
      isActive = true
    }
    sessionToken = session.sessionToken
    Glance.onChange(changed)
    live = this
  }

  override fun onGetRoot(pkg: String, uid: Int, hints: Bundle?) = if (allowed(pkg)) BrowserRoot(ROOT, null) else null

  /** The list holds the person's links: only this app, the system's media controllers, and the preinstalled car hosts see and drive it. */
  private fun allowed(pkg: String) = pkg == packageName ||
    MediaSessionManager.getSessionManager(this).isTrustedForMediaControl(currentBrowserInfo) ||
    (pkg in HOSTS && runCatching { packageManager.getApplicationInfo(pkg, 0).flags and ApplicationInfo.FLAG_SYSTEM != 0 }.getOrDefault(false))

  private fun tracks() = Glance.read(this).optJSONArray("media")?.let { a -> (0 until a.length()).map { a.getJSONObject(it) } }.orEmpty()

  override fun onLoadChildren(parentId: String, result: Result<MutableList<MediaBrowserCompat.MediaItem>>) {
    result.sendResult(tracks().map { m ->
      MediaBrowserCompat.MediaItem(MediaDescriptionCompat.Builder().setMediaId(m.getString("url")).setTitle(m.optString("title")).setSubtitle(m.optString("app"))
        .setMediaUri(Uri.parse(m.getString("url"))).build(), MediaBrowserCompat.MediaItem.FLAG_PLAYABLE)
    }.toMutableList())
  }

  private fun play(url: String) {
    val track = tracks().firstOrNull { it.optString("url") == url } ?: return // listed tracks only
    if (audio.requestAudioFocus(focus) != AudioManager.AUDIOFOCUS_REQUEST_GRANTED) { state(PlaybackStateCompat.STATE_ERROR); return }
    player?.release()
    ready = false; wanted = true; resume = false; last = url
    state(PlaybackStateCompat.STATE_BUFFERING)
    listen()
    val next = MediaPlayer()
    player = next
    runCatching {
      next.setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_MUSIC).build())
      next.setOnPreparedListener { ready = true; if (wanted) { it.start(); state(PlaybackStateCompat.STATE_PLAYING) } else state(PlaybackStateCompat.STATE_PAUSED) }
      next.setOnCompletionListener { stop() }
      next.setOnErrorListener { _, _, _ -> stop(); true }
      next.setDataSource(url)
      next.prepareAsync()
    }.onFailure {
      Log.w("UtopiaMedia", "a track could not be opened", it) // the address is the person's: not logged
      stop()
      state(PlaybackStateCompat.STATE_ERROR)
      return
    }
    session.setMetadata(MediaMetadataCompat.Builder().putString(MediaMetadataCompat.METADATA_KEY_TITLE, track.optString("title").ifBlank { url }).build())
  }

  /** Carries on with the loaded track, once the audio focus is ours; still loading: it starts when ready. */
  private fun start() {
    if (audio.requestAudioFocus(focus) != AudioManager.AUDIOFOCUS_REQUEST_GRANTED) return
    wanted = true; resume = false
    listen()
    if (ready) { player?.start(); state(PlaybackStateCompat.STATE_PLAYING) }
  }

  private fun pause() {
    wanted = false; resume = false
    if (player == null) return
    if (ready) player?.pause()
    state(PlaybackStateCompat.STATE_PAUSED)
  }

  private fun listen() {
    if (noisy) return
    ContextCompat.registerReceiver(this, unplugged, IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY), ContextCompat.RECEIVER_NOT_EXPORTED)
    noisy = true
  }

  private fun stop() {
    player?.release(); player = null
    ready = false; wanted = false; resume = false
    if (noisy) { unregisterReceiver(unplugged); noisy = false }
    audio.abandonAudioFocusRequest(focus)
    state(PlaybackStateCompat.STATE_STOPPED)
  }

  private fun state(s: Int) = session.setPlaybackState(PlaybackStateCompat.Builder()
    .setActions(PlaybackStateCompat.ACTION_PLAY or PlaybackStateCompat.ACTION_PAUSE or PlaybackStateCompat.ACTION_STOP or PlaybackStateCompat.ACTION_PLAY_FROM_MEDIA_ID)
    .setState(s, PlaybackStateCompat.PLAYBACK_POSITION_UNKNOWN, 1f).build())

  /** Player, audio focus, listener and session, once: when the service ends, or cars are switched off while one is still bound. */
  private fun close() {
    if (closed) return
    closed = true
    Glance.off(changed)
    stop()
    session.isActive = false
    session.release()
  }

  override fun onDestroy() { close(); if (live === this) live = null; super.onDestroy() }

  companion object {
    private const val ROOT = "utopia"
    /** Android Auto, Android Automotive's media screen and launcher, and the Assistant; each only as part of the system. */
    private val HOSTS = setOf("com.google.android.projection.gearhead", "com.android.car.media", "com.android.car.carlauncher", "com.google.android.googlequicksearchbox")
    private var live: UtopiaMedia? = null
    fun release() { live?.run { close(); stopSelf() }; live = null }
  }
}
