package com.dreamcomfort.admin

import android.content.Context

/** The phone-side settings (Admin → Calls & alerts, /admin/app-settings). */
object Prefs {
    private fun p(ctx: Context) = ctx.applicationContext.getSharedPreferences("dc_app", Context.MODE_PRIVATE)

    fun caller(ctx: Context) = p(ctx).getBoolean("caller", true)     // order card on calls
    fun after(ctx: Context) = p(ctx).getBoolean("after", true)       // "How did it go?" after a call
    fun outgoing(ctx: Context) = p(ctx).getBoolean("outgoing", true) // the same for calls I make
    fun silent(ctx: Context) = p(ctx).getBoolean("silent", true)     // new-order sound even on silent
    fun sound(ctx: Context) = p(ctx).getString("sound", "cash") ?: "cash" // "cash" | "classic"

    fun set(ctx: Context, key: String, value: String) {
        val e = p(ctx).edit()
        when (key) {
            "caller", "after", "outgoing", "silent" -> e.putBoolean(key, value == "true")
            "sound" -> if (value == "cash" || value == "classic") e.putString(key, value)
            else -> return
        }
        e.apply()
    }

    fun introShown(ctx: Context) = p(ctx).getBoolean("intro_v13", false)
    fun markIntro(ctx: Context) = p(ctx).edit().putBoolean("intro_v13", true).apply()

    fun soundRes(name: String) = if (name == "classic") R.raw.new_order else R.raw.cha_ching
}
