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
        nm.deleteNotificationChannel("orders") // v1.0 channel (default sound)
        // The same "new order" sound as the web admin.
        val sound = Uri.parse("${ContentResolver.SCHEME_ANDROID_RESOURCE}://$packageName/${R.raw.new_order}")
        val attrs = AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_NOTIFICATION)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
            .build()
        nm.createNotificationChannel(NotificationChannel(Push.CH_ORDERS, "নতুন অর্ডার", NotificationManager.IMPORTANCE_HIGH).apply {
            description = "প্রতিটা নতুন অর্ডারে সাথে সাথে শব্দসহ নোটিফিকেশন"
            setSound(sound, attrs)
            enableVibration(true)
            vibrationPattern = longArrayOf(0, 300, 150, 300)
            enableLights(true)
            lightColor = 0xFF2563EB.toInt()
        })
        nm.createNotificationChannel(NotificationChannel(Push.CH_QUIET, "নতুন অর্ডার (অ্যাপ খোলা থাকলে)", NotificationManager.IMPORTANCE_DEFAULT).apply {
            description = "অ্যাপ খোলা থাকলে admin পেজ নিজেই শব্দ করে, তাই এখানে শব্দ নেই"
            setSound(null, null)
        })
        nm.createNotificationChannel(NotificationChannel(Push.CH_ALERTS, "কুরিয়ার ও অন্যান্য সতর্কতা", NotificationManager.IMPORTANCE_DEFAULT).apply {
            description = "কুরিয়ার সমস্যা, WhatsApp বট বন্ধ, রিটার্ন ইত্যাদি"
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
