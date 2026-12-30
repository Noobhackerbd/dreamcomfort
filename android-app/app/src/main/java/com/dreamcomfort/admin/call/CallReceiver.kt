package com.dreamcomfort.admin.call

import android.Manifest
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Handler
import android.os.Looper
import android.provider.CallLog
import android.telephony.TelephonyManager
import androidx.core.content.ContextCompat
import com.dreamcomfort.admin.Prefs

/**
 * Follows the phone's calls. Ringing (or calling out) → the order card; call over →
 * "How did it go?" (answered) or the no-answer counter (outgoing, not picked up). The card
 * page decides whether the number has an order; for any other number nothing is shown.
 */
class CallReceiver : BroadcastReceiver() {
    override fun onReceive(ctx: Context, intent: Intent) {
        if (intent.action != TelephonyManager.ACTION_PHONE_STATE_CHANGED) return
        val app = ctx.applicationContext
        val st = app.getSharedPreferences("dc_call", Context.MODE_PRIVATE)
        val state = intent.getStringExtra(TelephonyManager.EXTRA_STATE) ?: return
        @Suppress("DEPRECATION")
        val number = intent.getStringExtra(TelephonyManager.EXTRA_INCOMING_NUMBER).orEmpty().trim()
        val prev = st.getString("state", TelephonyManager.EXTRA_STATE_IDLE)
        val now = System.currentTimeMillis()
        val e = st.edit()
        if (number.isNotEmpty()) e.putString("number", number)

        when (state) {
            TelephonyManager.EXTRA_STATE_RINGING -> {
                if (prev != TelephonyManager.EXTRA_STATE_RINGING) {
                    e.putString("dir", "in").putLong("start", now).putLong("off", 0)
                    if (number.isEmpty()) e.remove("number")
                }
                e.putString("state", state).apply()
                if (number.isNotEmpty() && Prefs.caller(app)) showOnce(app, st, number, "in")
            }
            TelephonyManager.EXTRA_STATE_OFFHOOK -> {
                if (prev == TelephonyManager.EXTRA_STATE_IDLE) {
                    // Calling out.
                    e.putString("dir", "out").putLong("start", now).putLong("off", now)
                    if (number.isEmpty()) e.remove("number")
                } else if (prev == TelephonyManager.EXTRA_STATE_RINGING) e.putLong("off", now)
                e.putString("state", state).apply()
                if (st.getString("dir", "in") == "out" && number.isNotEmpty() && Prefs.caller(app) && Prefs.outgoing(app)) showOnce(app, st, number, "out")
            }
            TelephonyManager.EXTRA_STATE_IDLE -> {
                e.putString("state", state).apply()
                if (prev == TelephonyManager.EXTRA_STATE_IDLE) return // the second copy of the same broadcast
                val dir = st.getString("dir", "in") ?: "in"
                val start = st.getLong("start", now)
                val off = st.getLong("off", 0)
                val saved = st.getString("number", "") ?: ""
                val pending = goAsync()
                // The call log is written a moment after the call ends.
                Handler(Looper.getMainLooper()).postDelayed({
                    try { afterCall(app, dir, start, off, saved) } finally { pending.finish() }
                }, 1800)
            }
        }
    }

    private fun showOnce(app: Context, st: android.content.SharedPreferences, number: String, dir: String) {
        val key = "$dir:$number"
        val now = System.currentTimeMillis()
        if (st.getString("shown", "") == key && now - st.getLong("shownAt", 0) < 15_000) return
        st.edit().putString("shown", key).putLong("shownAt", now).apply()
        CallerOverlay.show(app, number, "ring", dir)
    }

    private fun afterCall(app: Context, dir0: String, start: Long, off: Long, saved: String) {
        var dir = dir0
        var number = saved
        var seconds = if (off > 0) ((System.currentTimeMillis() - off) / 1000).toInt() else 0
        var answered = off > 0
        // The call log knows best (number, direction, real talk time).
        if (ContextCompat.checkSelfPermission(app, Manifest.permission.READ_CALL_LOG) == PackageManager.PERMISSION_GRANTED) {
            try {
                app.contentResolver.query(
                    CallLog.Calls.CONTENT_URI,
                    arrayOf(CallLog.Calls.NUMBER, CallLog.Calls.TYPE, CallLog.Calls.DURATION, CallLog.Calls.DATE),
                    null, null, "${CallLog.Calls.DATE} DESC",
                )?.use { c ->
                    if (c.moveToFirst() && c.getLong(3) >= start - 15_000) {
                        number = c.getString(0) ?: number
                        val type = c.getInt(1)
                        seconds = c.getInt(2)
                        when (type) {
                            CallLog.Calls.OUTGOING_TYPE -> { dir = "out"; answered = seconds > 0 }
                            CallLog.Calls.INCOMING_TYPE -> { dir = "in"; answered = seconds > 0 }
                            else -> { dir = "in"; answered = false } // missed, rejected, blocked
                        }
                    }
                }
            } catch (_: Exception) { }
        }
        if (number.isBlank() || !Prefs.caller(app)) { CallerOverlay.hide(); return }
        when {
            dir == "in" && answered && Prefs.after(app) -> CallerOverlay.show(app, number, "ended", "in", seconds)
            dir == "out" && Prefs.outgoing(app) && answered && Prefs.after(app) -> CallerOverlay.show(app, number, "ended", "out", seconds)
            dir == "out" && Prefs.outgoing(app) && !answered -> CallerOverlay.show(app, number, "noanswer", "out")
            else -> CallerOverlay.hide()
        }
    }
}
