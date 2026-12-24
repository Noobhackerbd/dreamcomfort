package com.dreamcomfort.admin.ui.screens

import android.annotation.SuppressLint
import android.content.Intent
import android.net.Uri
import android.webkit.CookieManager
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Refresh
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.viewinterop.AndroidView
import com.dreamcomfort.admin.BuildConfig
import com.dreamcomfort.admin.data.Api
import com.dreamcomfort.admin.data.SessionDto
import com.dreamcomfort.admin.ui.Nav
import com.dreamcomfort.admin.ui.TopBar
import com.dreamcomfort.admin.ui.theme.C
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.longOrNull

/**
 * A web-admin page inside the app, already signed in (the app hands its own session to the
 * page as the website's login cookie). Used for the sections that are not native screens yet.
 */
@SuppressLint("SetJavaScriptEnabled")
@Composable
fun WebScreen(path: String, title: String, go: Nav) {
    val base = BuildConfig.BASE_URL
    var progress by remember { mutableIntStateOf(0) }
    var pageTitle by remember { mutableStateOf(title) }
    var web by remember { mutableStateOf<WebView?>(null) }
    var ready by remember { mutableStateOf(false) }
    var fileCb by remember { mutableStateOf<ValueCallback<Array<Uri>>?>(null) }
    val pick = rememberLauncherForActivityResult(ActivityResultContracts.GetMultipleContents()) { uris ->
        fileCb?.onReceiveValue(uris.toTypedArray()); fileCb = null
    }

    // Fresh token first, so the page never has to refresh it itself.
    LaunchedEffect(Unit) {
        Api.ensureFresh(force = Api.session.expiresAt - System.currentTimeMillis() / 1000 < 1800)
        val cm = CookieManager.getInstance()
        cm.setAcceptCookie(true)
        val name = Api.session.cookieName
        val value = Api.webCookieValue()
        if (name.isNotBlank() && value != null) {
            cm.setCookie(base, "$name=$value; Path=/; Secure; SameSite=Lax; Max-Age=31536000")
            cm.flush()
        }
        ready = true
    }

    // If the page refreshed the login itself, keep the app's copy in step.
    DisposableEffect(Unit) {
        onDispose {
            try {
                val name = Api.session.cookieName
                val all = CookieManager.getInstance().getCookie(base) ?: return@onDispose
                val v = all.split("; ").firstOrNull { it.startsWith("$name=") }?.substringAfter("=") ?: return@onDispose
                if (!v.startsWith("base64-")) return@onDispose
                val txt = String(android.util.Base64.decode(v.removePrefix("base64-"), android.util.Base64.URL_SAFE or android.util.Base64.NO_PADDING or android.util.Base64.NO_WRAP))
                val o = Api.json.parseToJsonElement(txt).jsonObject
                val at = o["access_token"]?.jsonPrimitive?.content ?: return@onDispose
                val rt = o["refresh_token"]?.jsonPrimitive?.content ?: return@onDispose
                val exp = o["expires_at"]?.jsonPrimitive?.longOrNull ?: 0L
                if (rt != Api.session.refreshToken) Api.session.save(SessionDto(at, rt, exp), null, null)
            } catch (_: Exception) { }
            web?.destroy()
        }
    }

    BackHandler {
        val w = web
        if (w != null && w.canGoBack()) w.goBack() else go.back()
    }

    Column(Modifier.fillMaxSize()) {
        TopBar(pageTitle.ifBlank { "DC Admin" }, onBack = go.back, actions = {
            IconButton(onClick = { web?.reload() }) { Icon(Icons.Outlined.Refresh, "রিফ্রেশ", tint = C.text2) }
        })
        if (progress in 1..99) LinearProgressIndicator(progress = { progress / 100f }, modifier = Modifier.fillMaxWidth(), color = C.primary, trackColor = C.primarySoft)
        Box(Modifier.fillMaxSize()) {
            if (ready) AndroidView(
                modifier = Modifier.fillMaxSize(),
                factory = { ctx ->
                    WebView(ctx).apply {
                        settings.javaScriptEnabled = true
                        settings.domStorageEnabled = true
                        settings.cacheMode = WebSettings.LOAD_DEFAULT
                        settings.mediaPlaybackRequiresUserGesture = true
                        settings.userAgentString = settings.userAgentString + " DCAdminApp/" + BuildConfig.VERSION_NAME
                        CookieManager.getInstance().setAcceptThirdPartyCookies(this, false)
                        webViewClient = object : WebViewClient() {
                            override fun shouldOverrideUrlLoading(view: WebView, req: WebResourceRequest): Boolean {
                                val u = req.url
                                val host = Uri.parse(base).host
                                if ((u.scheme == "https" || u.scheme == "http") && (u.host == host || u.host == host?.removePrefix("www."))) {
                                    // Back to the app's own screens where there is one.
                                    val m = Regex("^/admin/orders/([^/]+)$").find(u.path ?: "")
                                    if (m != null) { go.order(m.groupValues[1]); return true }
                                    if (u.path == "/admin/login") { Api.session.clear(); return true }
                                    return false
                                }
                                try { ctx.startActivity(Intent(Intent.ACTION_VIEW, u).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) } catch (_: Exception) { }
                                return true
                            }
                            override fun onPageFinished(view: WebView, url: String?) {
                                val t = view.title.orEmpty()
                                if (t.isNotBlank() && title.isBlank()) pageTitle = t.substringBefore(" | ").substringBefore(" · ")
                            }
                        }
                        webChromeClient = object : WebChromeClient() {
                            override fun onProgressChanged(view: WebView, newProgress: Int) { progress = newProgress }
                            override fun onShowFileChooser(view: WebView, cb: ValueCallback<Array<Uri>>, params: FileChooserParams): Boolean {
                                fileCb?.onReceiveValue(null); fileCb = cb
                                val type = params.acceptTypes?.firstOrNull { it.isNotBlank() } ?: "*/*"
                                try { pick.launch(type) } catch (_: Exception) { fileCb = null; return false }
                                return true
                            }
                        }
                        loadUrl(base + path)
                        web = this
                    }
                },
            )
        }
    }
}
