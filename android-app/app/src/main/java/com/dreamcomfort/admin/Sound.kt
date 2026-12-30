package com.dreamcomfort.admin

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioManager
import android.media.MediaPlayer

/** Plays the order sound in the app itself (preview, open app, or "ring even on silent"). */
object Sound {
    private var player: MediaPlayer? = null

    fun play(ctx: Context, name: String = Prefs.sound(ctx), alarm: Boolean = false) {
        try {
            player?.release()
            val usage = if (alarm) AudioAttributes.USAGE_ALARM else AudioAttributes.USAGE_NOTIFICATION
            val mp = MediaPlayer()
            val afd = ctx.resources.openRawResourceFd(Prefs.soundRes(name)) ?: return
            mp.setAudioAttributes(AudioAttributes.Builder().setUsage(usage).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build())
            mp.setDataSource(afd.fileDescriptor, afd.startOffset, afd.length)
            afd.close()
            mp.setOnCompletionListener { it.release(); if (player === it) player = null }
            mp.prepare()
            mp.start()
            player = mp
        } catch (_: Exception) { }
    }

    /** The phone is on silent/vibrate (notification channels won't sound). */
    fun muted(ctx: Context): Boolean =
        ctx.getSystemService(AudioManager::class.java)?.ringerMode != AudioManager.RINGER_MODE_NORMAL
}
