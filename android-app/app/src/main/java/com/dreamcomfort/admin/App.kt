package com.dreamcomfort.admin

import android.app.Application
import android.app.NotificationChannel
import android.app.NotificationManager
import android.media.AudioAttributes
import android.media.RingtoneManager
import android.os.Build
import com.dreamcomfort.admin.data.Api
import com.dreamcomfort.admin.data.Session
import com.dreamcomfort.admin.push.Push
import com.google.firebase.FirebaseApp
import com.google.firebase.FirebaseOptions

class App : Application() {
    override fun onCreate() {
        super.onCreate()
        Api.session = Session(this)
        createChannels()
        initFirebase()
    }

    private fun createChannels() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val nm = getSystemService(NotificationManager::class.java)
        val sound = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION)
        val attrs = AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_NOTIFICATION_EVENT)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
            .build()
        nm.createNotificationChannel(NotificationChannel(Push.CH_ORDERS, "নতুন অর্ডার", NotificationManager.IMPORTANCE_HIGH).apply {
            description = "প্রতিটা নতুন অর্ডারে সাথে সাথে শব্দসহ নোটিফিকেশন"
            enableVibration(true)
            vibrationPattern = longArrayOf(0, 250, 120, 250)
            setSound(sound, attrs)
            enableLights(true)
            lightColor = 0xFF2563EB.toInt()
            lockscreenVisibility = android.app.Notification.VISIBILITY_PRIVATE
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
