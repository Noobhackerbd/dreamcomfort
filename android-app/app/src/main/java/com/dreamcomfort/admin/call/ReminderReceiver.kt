package com.dreamcomfort.admin.call

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import com.dreamcomfort.admin.MainActivity
import com.dreamcomfort.admin.R
import com.dreamcomfort.admin.push.Push

/** A "Call back" reminder set from the after-call card. */
class ReminderReceiver : BroadcastReceiver() {
    override fun onReceive(ctx: Context, intent: Intent) {
        val text = intent.getStringExtra("text") ?: "Call back"
        val url = intent.getStringExtra("url")?.takeIf { it.startsWith("/admin") } ?: "/admin"
        val id = (text + url).hashCode()
        val open = Intent(ctx, MainActivity::class.java).putExtra("url", url)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
        val n = NotificationCompat.Builder(ctx, Push.CH_REMIND)
            .setSmallIcon(R.drawable.ic_stat_dc)
            .setColor(0xFF2563EB.toInt())
            .setContentTitle("Reminder")
            .setContentText(text)
            .setAutoCancel(true)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setCategory(NotificationCompat.CATEGORY_REMINDER)
            .setContentIntent(PendingIntent.getActivity(ctx, id, open, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE))
            .build()
        try { NotificationManagerCompat.from(ctx).notify(id, n) } catch (_: SecurityException) { }
    }
}

/** "Confirm" on a new-order notification → the order card floats up, one tap from confirming. */
class OrderActionReceiver : BroadcastReceiver() {
    override fun onReceive(ctx: Context, intent: Intent) {
        val phone = intent.getStringExtra("phone") ?: return
        NotificationManagerCompat.from(ctx).cancel(intent.getIntExtra("nid", 0))
        CallerOverlay.show(ctx, phone, "ring", "in")
    }
}
