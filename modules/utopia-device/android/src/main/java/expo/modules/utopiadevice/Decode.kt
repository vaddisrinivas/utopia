package expo.modules.utopiadevice

import android.media.MediaCodec
import android.media.MediaExtractor
import android.media.MediaFormat
import java.io.File
import java.nio.ByteOrder

/** A recording Android can play (m4a, mp3, ogg, wav) as raw 16-bit mono sound, which is what its speech recognizer reads. Returns the sample rate. Blocks. */
object Decode {
  fun toPcm(path: String, out: File): Int {
    val ex = MediaExtractor()
    var codec: MediaCodec? = null
    try {
      ex.setDataSource(path)
      val track = (0 until ex.trackCount).firstOrNull { ex.getTrackFormat(it).getString(MediaFormat.KEY_MIME)?.startsWith("audio/") == true } ?: throw IllegalArgumentException("That file has no sound")
      ex.selectTrack(track)
      val format = ex.getTrackFormat(track)
      var rate = format.getInteger(MediaFormat.KEY_SAMPLE_RATE)
      var channels = format.getInteger(MediaFormat.KEY_CHANNEL_COUNT)
      val c = MediaCodec.createDecoderByType(format.getString(MediaFormat.KEY_MIME)!!).also { codec = it }
      c.configure(format, null, null, 0)
      c.start()
      val info = MediaCodec.BufferInfo()
      var fed = false
      out.outputStream().buffered().use { o ->
        while (true) {
          if (!fed) {
            val i = c.dequeueInputBuffer(10_000)
            if (i >= 0) {
              val n = ex.readSampleData(c.getInputBuffer(i)!!, 0)
              fed = n < 0
              c.queueInputBuffer(i, 0, maxOf(n, 0), if (fed) 0 else ex.sampleTime, if (fed) MediaCodec.BUFFER_FLAG_END_OF_STREAM else 0)
              if (!fed) ex.advance()
            }
          }
          val x = c.dequeueOutputBuffer(info, 10_000)
          if (x == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
            rate = c.outputFormat.getInteger(MediaFormat.KEY_SAMPLE_RATE)
            channels = c.outputFormat.getInteger(MediaFormat.KEY_CHANNEL_COUNT)
          } else if (x >= 0) {
            val samples = c.getOutputBuffer(x)!!.order(ByteOrder.nativeOrder()).asShortBuffer()
            repeat(info.size / 2 / channels) {
              var sum = 0
              repeat(channels) { sum += samples.get() }
              val s = sum / channels
              o.write(s and 255)
              o.write(s shr 8 and 255)
            }
            c.releaseOutputBuffer(x, false)
            if (info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM != 0) break
          }
        }
      }
      return rate
    } catch (e: Exception) {
      out.delete()
      throw e
    } finally {
      codec?.release()
      ex.release()
    }
  }
}
