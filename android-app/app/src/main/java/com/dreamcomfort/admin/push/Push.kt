package com.dreamcomfort.admin.push

import android.Manifest
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import com.dreamcomfort.admin.MainActivity
import com.dreamcomfort.admin.R
import com.dreamcomfort.admin.data.Api
import com.google.firebase.FirebaseApp
import com.google.firebase.messaging.FirebaseMessaging
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import kotlinx.coroutines.tasks.await

object Push {
    const val CH_ORDERS = "orders"
    const val CH_ALERTS = "alerts"
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    /** Firebase is set up in this build (firebase.properties). */
    fun available(ctx: Context): Boolean = FirebaseApp.getApps(ctx).isNotEmpty()

    fun permitted(ctx: Context): Boolean =
        Build.VERSION.SDK_INT < 33 ||
            ContextCompat.checkSelfPermission(ctx, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED

    /** Send this phone's push token to the website (after sign-in and whenever it changes). */
    fun register(ctx: Context) {
        if (!available(ctx) || !Api.session.signedIn.value) return
        scope.launch {
            try {
                val token = FirebaseMessaging.getInstance().token.await()
                Api.session.fcmToken = token
                Api.registerPush(token, "${Build.MANUFACTURER} ${Build.MODEL}".take(80))
            } catch (_: Exception) { }
        }
    }

    suspend fun unregister(ctx: Context) {
        val t = Api.session.fcmToken ?: return
        Api.unregisterPush(t)
        if (available(ctx)) try { FirebaseMessaging.getInstance().deleteToken().await() } catch (_: Exception) { }
        Api.session.fcmToken = null
    }

    fun show(ctx: Context, data: Map<String, String>) {
        if (!permitted(ctx)) return
        val kind = data["kind"] ?: "alert"
        val orderId = data["orderId"]
        val title = data["title"] ?: "DC Admin"
        val body = data["body"] ?: ""
        val id = (data["tag"] ?: title).hashCode()

        val open = Intent(ctx, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
            putExtra("orderId", orderId)
            putExtra("url", data["url"])
        }
        val pOpen = PendingIntent.getActivity(ctx, id, open, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)

        val b = NotificationCompat.Builder(ctx, if (kind == "order") CH_ORDERS else CH_ALERTS)
            .setSmallIcon(R.drawable.ic_stat_dc)
            .setColor(0xFF2563EB.toInt())
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(body))
            .setAutoCancel(true)
            .setContentIntent(pOpen)
            .setPriority(if (kind == "order") NotificationCompat.PRIORITY_HIGH else NotificationCompat.PRIORITY_DEFAULT)
            .setCategory(if (kind == "order") NotificationCompat.CATEGORY_MESSAGE else NotificationCompat.CATEGORY_STATUS)

        val phone = data["phone"]?.filter { it.isDigit() }
        if (kind == "order" && !phone.isNullOrBlank()) {
            val local = if (phone.startsWith("880")) "0" + phone.drop(3) else if (phone.startsWith("88")) phone.drop(2) else phone
            val dial = Intent(Intent.ACTION_DIAL, Uri.parse("tel:$local")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            b.addAction(0, "কল করুন", PendingIntent.getActivity(ctx, id + 1, dial, PendingIntent.FLAG_IMMUTABLE))
        }
        if (orderId != null) b.addAction(0, "অর্ডার খুলুন", pOpen)

        try { NotificationManagerCompat.from(ctx).notify(id, b.build()) } catch (_: SecurityException) { }
    }
}

class PushService : FirebaseMessagingService() {
    override fun onNewToken(token: String) {
        Api.session.fcmToken = token
        Push.register(applicationContext)
    }

    override fun onMessageReceived(message: RemoteMessage) {
        val data = message.data.toMutableMap()
        message.notification?.let { n ->
            data.putIfAbsent("title", n.title ?: "")
            data.putIfAbsent("body", n.body ?: "")
        }
        Push.show(applicationContext, data)
    }
}
