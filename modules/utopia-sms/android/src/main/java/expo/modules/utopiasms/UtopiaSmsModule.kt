package expo.modules.utopiasms

import android.app.Activity
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.Handler
import android.os.Looper
import androidx.core.content.ContextCompat
import androidx.core.os.BundleCompat
import com.google.android.gms.auth.api.phone.SmsRetriever
import com.google.android.gms.common.api.CommonStatusCodes
import com.google.android.gms.common.api.Status
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

private const val CONSENT = 0x5e5 // request code of Google's "let Utopia read this message?" sheet

/**
 * One text the person approves, through Google's SMS User Consent API, so Utopia never holds READ_SMS.
 * Play services waits up to 5 minutes for the next message that has a 4–10 character code and comes from someone not in contacts,
 * then asks to share that one message. receive() resolves its text, null when declined, and fails when 5 minutes pass.
 */
class UtopiaSmsModule : Module() {
  private var pending: Promise? = null
  private var receiver: BroadcastReceiver? = null
  private val main = Handler(Looper.getMainLooper())
  private val noSheet = Runnable { done(null, "The code wasn't shared in time") }

  private fun stopListening() {
    receiver?.let { r -> runCatching { appContext.reactContext?.unregisterReceiver(r) } }
    receiver = null
  }

  private fun done(text: String?, error: String? = null) {
    stopListening()
    main.removeCallbacks(noSheet)
    val p = pending ?: return
    pending = null
    if (error != null) p.reject("ERR_SMS_CODE", error, null) else p.resolve(text)
  }

  override fun definition() = ModuleDefinition {
    Name("UtopiaSms")

    AsyncFunction("receive") { promise: Promise ->
      val context = appContext.reactContext ?: throw Exceptions.ReactContextLost()
      done(null) // a newer wait replaces an older one
      pending = promise
      val r = object : BroadcastReceiver() {
        override fun onReceive(c: Context, intent: Intent) {
          val extras = intent.extras ?: return
          when (BundleCompat.getParcelable(extras, SmsRetriever.EXTRA_STATUS, Status::class.java)?.statusCode) {
            CommonStatusCodes.SUCCESS -> {
              stopListening()
              val consent = BundleCompat.getParcelable(extras, SmsRetriever.EXTRA_CONSENT_INTENT, Intent::class.java)
              val activity = appContext.currentActivity
              // launch only Google's own sheet: the intent arrives in a broadcast
              if (consent == null || activity == null || consent.resolveActivity(activity.packageManager)?.packageName != "com.google.android.gms") return done(null)
              // Android drops a start from the background without an error, and then no result comes: give up after 5 minutes
              main.postDelayed(noSheet, 5 * 60_000L)
              runCatching { activity.startActivityForResult(consent, CONSENT) }.onFailure { done(null, "Couldn't ask to read that text") }
            }
            CommonStatusCodes.TIMEOUT -> done(null, "No text with a code came in 5 minutes")
            else -> done(null, "Couldn't wait for a text")
          }
        }
      }
      receiver = r
      ContextCompat.registerReceiver(context, r, IntentFilter(SmsRetriever.SMS_RETRIEVED_ACTION), SmsRetriever.SEND_PERMISSION, null, ContextCompat.RECEIVER_EXPORTED)
      SmsRetriever.getClient(context).startSmsUserConsent(null).addOnFailureListener { done(null, "Reading a code from a text needs Google Play services") }
    }

    OnActivityResult { _, payload ->
      if (payload.requestCode == CONSENT) done(if (payload.resultCode == Activity.RESULT_OK) payload.data?.getStringExtra(SmsRetriever.EXTRA_SMS_MESSAGE) else null)
    }

    OnDestroy { done(null) }
  }
}
