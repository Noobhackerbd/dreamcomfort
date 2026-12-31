package com.dreamcomfort.admin

import android.app.Application
import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.ContentResolver
import android.media.AudioAttributes
import android.net.Uri
import android.os.Build
import com.dreamcomfort.admin.push.Push
import com.google.firebase.FirebaseApp
import com.google.firebase.FirebaseOptions

class App : Application() {
    override fun onCreate() {
        super.onCreate()
        createChannels()
        initFirebase()
    }

    private fun createChannels() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val nm = getSystemService(NotificationManager::class.java)
        nm.deleteNotificationChannel("orders")    // v1.0
        nm.deleteNotificationChannel("orders_v2") // v1.1–1.2 (a channel's sound can't change, so new ones)
        nm.deleteNotificationChannel("orders_cash") // v1.3 cha-ching
        val attrs = AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_NOTIFICATION)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
            .build()
        fun orders(id: String, name: String, raw: Int) = NotificationChannel(id, name, NotificationManager.IMPORTANCE_HIGH).apply {
            description = "Every new order, instantly, with sound"
            setSound(Uri.parse("${ContentResolver.SCHEME_ANDROID_RESOURCE}://$packageName/$raw"), attrs)
            enableVibration(true)
            vibrationPattern = longArrayOf(0, 250, 120, 250)
            enableLights(true)
            lightColor = 0xFF2563EB.toInt()
        }
        nm.createNotificationChannel(orders(Push.CH_CASH, "New orders (sale sound)", R.raw.cha_ching))
        nm.createNotificationChannel(orders(Push.CH_CLASSIC, "New orders (classic sound)", R.raw.new_order))
        nm.createNotificationChannel(NotificationChannel(Push.CH_QUIET, "New orders (app open)", NotificationManager.IMPORTANCE_DEFAULT).apply {
            description = "While the app is open it plays the sound itself"
            setSound(null, null)
        })
        nm.createNotificationChannel(NotificationChannel(Push.CH_ALERTS, "Courier & other alerts", NotificationManager.IMPORTANCE_DEFAULT).apply {
            description = "Courier problems, returns, WhatsApp bot down"
        })
        nm.createNotificationChannel(NotificationChannel(Push.CH_REMIND, "Call-back reminders", NotificationManager.IMPORTANCE_HIGH).apply {
            description = "Reminders set from the after-call card"
        })
    }

    private fun initFirebase() {
        if (BuildConfig.FB_APP_ID.isBlank() || BuildConfig.FB_PROJECT_ID.isBlank()) return
        if (FirebaseApp.getApps(this).isNotEmpty()) return
        try {
            FirebaseApp.initializeApp(
                this,
                FirebaseOptions.Builder()
                    .setApplicationId(BuildConfig.FB_APP_ID)
                    .setApiKey(BuildConfig.FB_API_KEY)
                    .setProjectId(BuildConfig.FB_PROJECT_ID)
                    .setGcmSenderId(BuildConfig.FB_SENDER_ID)
                    .build(),
            )
        } catch (_: Exception) { }
    }
}
