package com.dreamcomfort.admin.data

import android.content.Context
import android.content.SharedPreferences
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow

/**
 * The signed-in session, kept in Android's encrypted storage. The person signs in once; the
 * app refreshes the token by itself and only asks again after Log out (or if the password was
 * changed on the website, which ends every session).
 */
class Session(context: Context) {
    private val prefs: SharedPreferences = try {
        val key = MasterKey.Builder(context).setKeyScheme(MasterKey.KeyScheme.AES256_GCM).build()
        EncryptedSharedPreferences.create(
            context, "dc_session", key,
            EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
            EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM,
        )
    } catch (e: Exception) {
        // Very old / broken keystore: fall back to private app storage.
        context.getSharedPreferences("dc_session_plain", Context.MODE_PRIVATE)
    }

    private val _signedIn = MutableStateFlow(prefs.getString("refresh", null) != null)
    val signedIn: StateFlow<Boolean> = _signedIn

    val accessToken: String? get() = prefs.getString("access", null)
    val refreshToken: String? get() = prefs.getString("refresh", null)
    val expiresAt: Long get() = prefs.getLong("expires", 0L)
    val email: String get() = prefs.getString("email", "") ?: ""
    val name: String get() = prefs.getString("name", "") ?: ""
    val role: String get() = prefs.getString("role", "owner") ?: "owner"
    val cookieName: String get() = prefs.getString("cookie", "") ?: ""
    var fcmToken: String?
        get() = prefs.getString("fcm", null)
        set(v) { prefs.edit().putString("fcm", v).apply() }
    val isOwner: Boolean get() = role == "owner"

    fun save(s: SessionDto, user: UserDto?, cookie: String?) {
        prefs.edit().apply {
            putString("access", s.accessToken)
            putString("refresh", s.refreshToken)
            putLong("expires", s.expiresAt)
            user?.let {
                putString("email", it.email)
                putString("name", it.name)
                putString("role", it.role)
            }
            if (!cookie.isNullOrBlank()) putString("cookie", cookie)
        }.apply()
        _signedIn.value = true
    }

    fun clear() {
        val fcm = fcmToken
        prefs.edit().clear().apply()
        fcmToken = fcm
        _signedIn.value = false
    }
}
