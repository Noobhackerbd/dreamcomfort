package com.dreamcomfort.admin

import android.Manifest
import android.content.Intent
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.splashscreen.SplashScreen.Companion.installSplashScreen
import com.dreamcomfort.admin.push.Push
import com.dreamcomfort.admin.ui.AppRoot
import com.dreamcomfort.admin.ui.theme.DCTheme
import kotlinx.coroutines.flow.MutableStateFlow

class MainActivity : ComponentActivity() {
    /** An order to open (from a notification tap). */
    val openOrder = MutableStateFlow<String?>(null)

    private val askNotify = registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        if (granted) Push.register(this)
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        installSplashScreen()
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        handle(intent)
        setContent {
            DCTheme {
                AppRoot(activity = this)
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        handle(intent)
    }

    private fun handle(i: Intent?) {
        val id = i?.getStringExtra("orderId") ?: i?.getStringExtra("url")?.let { Regex("/admin/orders/([^/?#]+)").find(it)?.groupValues?.get(1) }
        if (!id.isNullOrBlank()) openOrder.value = id
    }

    /** After sign-in: ask for notification permission (Android 13+) and register for pushes. */
    fun afterSignIn() {
        if (Build.VERSION.SDK_INT >= 33 && !Push.permitted(this)) askNotify.launch(Manifest.permission.POST_NOTIFICATIONS)
        else Push.register(this)
    }
}
