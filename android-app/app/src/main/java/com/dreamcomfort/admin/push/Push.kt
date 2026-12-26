package com.dreamcomfort.admin.push

import android.Manifest
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.util.Base64
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import com.dreamcomfort.admin.BuildConfig
import com.dreamcomfort.admin.MainActivity
import com.dreamcomfort.admin.R
import com.google.firebase.FirebaseApp
import com.google.firebase.messaging.FirebaseMessaging
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors

/**
 * Pushes. The admin itself is the website (MainActivity shows it); the app only adds the
 * instant notification with sound. The phone's push token is sent to the website with the
 * admin's own login (read from the web page's login cookie).
 */
object Push {
    const val CH_ORDERS = "orders_v2"
    const val CH_QUIET = "orders_quiet"
    const val CH_ALERTS = "alerts"
    private val io = Executors.newSingleThreadExecutor()

    /** True while the admin is on screen (the page plays its own new-order sound then). */
    @Volatile var foreground = false

    fun available(ctx: Context): Boolean = FirebaseApp.getApps(ctx).isNotEmpty()

    fun permitted(ctx: Context): Boolean =
        Build.VERSION.SDK_INT < 33 ||
            ContextCompat.checkSelfPermission(ctx, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED

    private fun prefs(ctx: Context) = ctx.getSharedPreferences("dc_push", Context.MODE_PRIVATE)

    /** Send this phone's token to the website, signed in as [bearer]. Re-sent at most every 6 h. */
    fun register(ctx: Context, bearer: String, force: Boolean = false) {
        if (!available(ctx)) return
        val app = ctx.applicationContext
        FirebaseMessaging.getInstance().token.addOnSuccessListener { token ->
            val p = prefs(app)
            val same = p.getString("token", null) == token && p.getString("who", null) == subject(bearer)
            if (!force && same && System.currentTimeMillis() - p.getLong("at", 0) < 6 * 3600_000) return@addOnSuccessListener
            io.execute {
                val body = JSONObject().put("token", token).put("device", "${Build.MANUFACTURER} ${Build.MODEL}".take(80)).toString()
                if (http("POST", "/api/app/push", body, bearer) in 200..299) {
                    p.edit().putString("token", token).putString("who", subject(bearer)).putLong("at", System.currentTimeMillis()).apply()
                }
            }
        }
    }

    /** Signed out on the website → stop pushes to this phone. */
    fun unregister(ctx: Context) {
        val p = prefs(ctx.applicationContext)
        val token = p.getString("token", null) ?: return
        p.edit().clear().apply()
        io.execute { http("DELETE", "/api/app/push", JSONObject().put("token", token).toString(), null) }
    }

    fun isRegistered(ctx: Context) = prefs(ctx).getString("token", null) != null

    private fun subject(jwt: String): String = try {
        JSONObject(String(Base64.decode(jwt.split(".")[1], Base64.URL_SAFE or Base64.NO_PADDING or Base64.NO_WRAP))).optString("sub")
    } catch (e: Exception) { "" }

    private fun http(method: String, path: String, body: String, bearer: String?): Int = try {
        val c = URL(BuildConfig.BASE_URL + path).openConnection() as HttpURLConnection
        c.requestMethod = method
        c.connectTimeout = 15000; c.readTimeout = 20000
        c.setRequestProperty("Content-Type", "application/json")
        if (bearer != null) c.setRequestProperty("Authorization", "Bearer $bearer")
        c.doOutput = true
        c.outputStream.use { it.write(body.toByteArray()) }
        val code = c.responseCode
        c.disconnect()
        code
    } catch (e: Exception) { -1 }

    fun show(ctx: Context, data: Map<String, String>) {
        if (!permitted(ctx)) return
        val kind = data["kind"] ?: "alert"
        val orderId = data["orderId"]
        val title = data["title"] ?: "DC Admin"
        val body = data["body"] ?: ""
        val id = (data["tag"] ?: title).hashCode()

        val open = Intent(ctx, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
            putExtra("url", data["url"] ?: (orderId?.let { "/admin/orders/$it" } ?: "/admin"))
        }
        val pOpen = PendingIntent.getActivity(ctx, id, open, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        val channel = when {
            kind != "order" -> CH_ALERTS
            foreground -> CH_QUIET // the open admin page plays the sound itself
            else -> CH_ORDERS
        }
        val b = NotificationCompat.Builder(ctx, channel)
            .setSmallIcon(R.drawable.ic_stat_dc)
            .setColor(0xFF2563EB.toInt())
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(body))
            .setAutoCancel(true)
            .setContentIntent(pOpen)
            .setPriority(if (kind == "order") NotificationCompat.PRIORITY_HIGH else NotificationCompat.PRIORITY_DEFAULT)
            .setCategory(if (kind == "order") NotificationCompat.CATEGORY_MESSAGE else NotificationCompat.CATEGORY_STATUS)
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)

        val phone = data["phone"]?.filter { it.isDigit() }
        if (kind == "order" && !phone.isNullOrBlank()) {
            val local = if (phone.startsWith("880")) "0" + phone.drop(3) else if (phone.startsWith("88") && phone.length > 11) phone.drop(2) else phone
            val dial = Intent(Intent.ACTION_DIAL, Uri.parse("tel:$local")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            b.addAction(0, "কল করুন", PendingIntent.getActivity(ctx, id + 1, dial, PendingIntent.FLAG_IMMUTABLE))
        }
        b.addAction(0, if (orderId != null) "অর্ডার খুলুন" else "খুলুন", pOpen)
        try { NotificationManagerCompat.from(ctx).notify(id, b.build()) } catch (_: SecurityException) { }
    }
}

class PushService : FirebaseMessagingService() {
    override fun onNewToken(token: String) {
        // Sent with the admin's login the next time the app opens (MainActivity).
        getSharedPreferences("dc_push", MODE_PRIVATE).edit().putLong("at", 0).apply()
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
