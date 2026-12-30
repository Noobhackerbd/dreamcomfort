package com.dreamcomfort.admin

import android.Manifest
import android.annotation.SuppressLint
import android.app.DownloadManager
import android.content.ContentValues
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.print.PrintAttributes
import android.print.PrintManager
import android.provider.MediaStore
import android.util.Base64
import android.view.View
import android.view.ViewGroup
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.PermissionRequest
import android.webkit.URLUtil
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.TextView
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.content.ContextCompat
import androidx.core.splashscreen.SplashScreen.Companion.installSplashScreen
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import com.dreamcomfort.admin.push.Push
import com.dreamcomfort.admin.call.CallerOverlay
import android.os.PowerManager
import android.provider.Settings
import org.json.JSONObject

/**
 * The whole app is the web admin itself (same pages, same features, same updates the moment
 * the website changes). The app adds what a browser tab can't: instant push notifications with
 * the new-order sound even when the phone is locked, staying signed in, camera for parcel
 * scanning, file downloads and printing.
 */
class MainActivity : ComponentActivity() {
    private val base = BuildConfig.BASE_URL
    private val host = Uri.parse(base).host ?: ""
    private lateinit var web: WebView
    private lateinit var bar: ProgressBar
    private lateinit var offline: View
    private var fileCb: ValueCallback<Array<Uri>>? = null
    private var pendingPermission: PermissionRequest? = null
    private var splashDone = false
    @Volatile private var pageHost = ""

    private val pickFiles = registerForActivityResult(ActivityResultContracts.GetMultipleContents()) { uris ->
        fileCb?.onReceiveValue(uris.toTypedArray()); fileCb = null
    }
    private val askCamera = registerForActivityResult(ActivityResultContracts.RequestPermission()) { ok ->
        val r = pendingPermission ?: return@registerForActivityResult
        pendingPermission = null
        if (ok) r.grant(arrayOf(PermissionRequest.RESOURCE_VIDEO_CAPTURE)) else r.deny()
    }
    private val askNotify = registerForActivityResult(ActivityResultContracts.RequestPermission()) { }
    private val askPhone = registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        val splash = installSplashScreen()
        splash.setKeepOnScreenCondition { !splashDone }
        super.onCreate(savedInstanceState)
        window.statusBarColor = Color.WHITE
        window.navigationBarColor = Color.WHITE

        val root = FrameLayout(this)
        web = WebView(this)
        bar = ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal).apply {
            isIndeterminate = false; max = 100
            progressTintList = android.content.res.ColorStateList.valueOf(0xFF2563EB.toInt())
        }
        offline = offlineView()
        root.addView(web, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        root.addView(bar, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 8))
        root.addView(offline, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        setContentView(root)
        ViewCompat.setOnApplyWindowInsetsListener(root) { v, insets ->
            val s = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.ime())
            v.setPadding(s.left, s.top, s.right, s.bottom); insets
        }

        CookieManager.getInstance().setAcceptCookie(true)
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, true) // Facebook connect on the Chat Bot page
        web.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            databaseEnabled = true
            mediaPlaybackRequiresUserGesture = false // the admin's new-order sound
            cacheMode = WebSettings.LOAD_DEFAULT
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            allowFileAccess = false
            javaScriptCanOpenWindowsAutomatically = true
            setSupportMultipleWindows(false)
            userAgentString = "$userAgentString DCAdminApp/${BuildConfig.VERSION_NAME}"
        }
        web.addJavascriptInterface(Bridge(), "DCApp")
        web.webViewClient = Client()
        web.webChromeClient = Chrome()
        web.setDownloadListener { url, ua, cd, mime, _ -> download(url, ua, cd, mime) }

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (web.canGoBack()) web.goBack() else moveTaskToBack(true)
            }
        })

        if (savedInstanceState != null) web.restoreState(savedInstanceState)
        else web.loadUrl(base + startPath(intent))

        if (Build.VERSION.SDK_INT >= 33 && !Push.permitted(this)) askNotify.launch(Manifest.permission.POST_NOTIFICATIONS)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        intent.getStringExtra("url")?.let { web.loadUrl(base + it.takeIf { p -> p.startsWith("/") }.orEmpty().ifBlank { "/admin" }) }
    }

    override fun onResume() { super.onResume(); Push.foreground = true; web.onResume() }
    override fun onPause() { Push.foreground = false; web.onPause(); CookieManager.getInstance().flush(); super.onPause() }
    override fun onSaveInstanceState(outState: Bundle) { super.onSaveInstanceState(outState); web.saveState(outState) }

    private fun startPath(i: Intent?): String = i?.getStringExtra("url")?.takeIf { it.startsWith("/") } ?: "/admin"

    // ---------------------------------------------------------------- login → push

    /** The website's Supabase login cookie (plain or split into .0/.1 parts), decoded. */
    private fun webSession(): JSONObject? {
        val all = CookieManager.getInstance().getCookie(base) ?: return null
        val jar = all.split(";").map { it.trim() }.mapNotNull { c -> c.indexOf('=').takeIf { it > 0 }?.let { c.substring(0, it) to c.substring(it + 1) } }.toMap()
        val name = jar.keys.firstOrNull { it.startsWith("sb-") && it.endsWith("-auth-token") }
            ?: jar.keys.firstOrNull { it.startsWith("sb-") && it.contains("-auth-token.") }?.substringBeforeLast(".")
            ?: return null
        var v = jar[name] ?: (0..9).mapNotNull { jar["$name.$it"] }.joinToString("")
        if (v.isBlank()) return null
        v = Uri.decode(v)
        return try {
            val txt = if (v.startsWith("base64-")) String(Base64.decode(v.removePrefix("base64-"), Base64.URL_SAFE or Base64.NO_PADDING or Base64.NO_WRAP)) else v
            val j = if (txt.trim().startsWith("[")) org.json.JSONArray(txt).let { a -> JSONObject().put("access_token", a.optString(0)) } else JSONObject(txt)
            j
        } catch (e: Exception) { null }
    }

    private fun afterPage(url: String) {
        val path = Uri.parse(url).path ?: ""
        if (Uri.parse(url).host != host) return
        if (path.startsWith("/admin/login")) {
            if (Push.isRegistered(this)) Push.unregister(this) // signed out
            return
        }
        if (!path.startsWith("/admin")) return
        val token = webSession()?.optString("access_token").orEmpty()
        if (token.split(".").size == 3) Push.register(this, token)
        // v1.3: once, show Calls & alerts so the call popup can be switched on.
        if (!Prefs.introShown(this) && !path.startsWith("/admin/app-settings")) {
            Prefs.markIntro(this)
            if (!phoneAllowed() || !CallerOverlay.canShow(this)) web.loadUrl("$base/admin/app-settings")
        }
    }

    private fun phoneAllowed() = listOf(Manifest.permission.READ_PHONE_STATE, Manifest.permission.READ_CALL_LOG)
        .all { ContextCompat.checkSelfPermission(this, it) == PackageManager.PERMISSION_GRANTED }

    private fun batteryFree() = Build.VERSION.SDK_INT < 23 ||
        getSystemService(PowerManager::class.java)?.isIgnoringBatteryOptimizations(packageName) == true

    // ---------------------------------------------------------------- page clients

    private inner class Client : WebViewClient() {
        override fun shouldOverrideUrlLoading(view: WebView, req: WebResourceRequest): Boolean {
            val u = req.url
            val scheme = u.scheme ?: ""
            val h = u.host ?: ""
            // WhatsApp, phone, SMS, email, maps… → the phone's own apps.
            val external = scheme !in listOf("http", "https") ||
                h == "wa.me" || h.endsWith("whatsapp.com") || h == "play.google.com" || h.endsWith("maps.google.com")
            if (external) {
                try {
                    val i = if (scheme == "intent") Intent.parseUri(u.toString(), Intent.URI_INTENT_SCHEME) else Intent(Intent.ACTION_VIEW, u)
                    startActivity(i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                } catch (_: Exception) { toast("No app can open this") }
                return true
            }
            return false // the admin, Facebook connect, courier sites… stay inside the app
        }

        override fun onPageStarted(view: WebView, url: String, favicon: android.graphics.Bitmap?) {
            pageHost = Uri.parse(url).host ?: ""
        }

        override fun onPageFinished(view: WebView, url: String) {
            splashDone = true
            bar.visibility = View.GONE
            view.evaluateJavascript(INJECT, null)
            afterPage(url)
        }

        override fun onReceivedError(view: WebView, req: WebResourceRequest, err: WebResourceError) {
            if (req.isForMainFrame) { splashDone = true; offline.visibility = View.VISIBLE }
        }
    }

    private inner class Chrome : WebChromeClient() {
        override fun onProgressChanged(view: WebView, p: Int) {
            bar.progress = p
            bar.visibility = if (p in 1..99) View.VISIBLE else View.GONE
        }

        override fun onShowFileChooser(view: WebView, cb: ValueCallback<Array<Uri>>, params: FileChooserParams): Boolean {
            fileCb?.onReceiveValue(null); fileCb = cb
            val type = params.acceptTypes?.firstOrNull { it.isNotBlank() }?.split(",")?.first()?.trim()?.ifBlank { null } ?: "*/*"
            return try { pickFiles.launch(if (type.startsWith(".")) "*/*" else type); true } catch (e: Exception) { fileCb = null; false }
        }

        // Camera for parcel scanning (Dispatch / Returns).
        override fun onPermissionRequest(request: PermissionRequest) {
            runOnUiThread {
                if (Uri.parse(request.origin.toString()).host != host || PermissionRequest.RESOURCE_VIDEO_CAPTURE !in request.resources) { request.deny(); return@runOnUiThread }
                if (ContextCompat.checkSelfPermission(this@MainActivity, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
                    request.grant(arrayOf(PermissionRequest.RESOURCE_VIDEO_CAPTURE))
                } else { pendingPermission = request; askCamera.launch(Manifest.permission.CAMERA) }
            }
        }
    }

    // ---------------------------------------------------------------- downloads & print

    private fun download(url: String, ua: String?, cd: String?, mime: String?) {
        if (url.startsWith("blob:") || url.startsWith("data:")) {
            // Files the page builds itself (CSV exports): read them in the page, save here.
            val name = URLUtil.guessFileName(url, cd, mime).replace("'", "")
            web.evaluateJavascript(
                "(function(){fetch('$url').then(r=>r.blob()).then(b=>{var f=new FileReader();f.onload=function(){DCApp.saveFile('$name',b.type||'${mime ?: "application/octet-stream"}',String(f.result).split(',')[1]||'')};f.readAsDataURL(b)})})()",
                null,
            )
            return
        }
        try {
            val name = URLUtil.guessFileName(url, cd, mime)
            val req = DownloadManager.Request(Uri.parse(url))
                .addRequestHeader("Cookie", CookieManager.getInstance().getCookie(url) ?: "")
                .addRequestHeader("User-Agent", ua ?: "")
                .setMimeType(mime)
                .setTitle(name)
                .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
                .setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, name)
            getSystemService(DownloadManager::class.java).enqueue(req)
            toast("Downloading: $name")
        } catch (e: Exception) { toast("Download failed") }
    }

    inner class Bridge {
        @JavascriptInterface fun isApp(): Boolean = true
        @JavascriptInterface fun version(): String = BuildConfig.VERSION_NAME

        // ---- Calls & alerts (/admin/app-settings) and the new-order sound
        @JavascriptInterface fun callerStatus(): String {
            if (pageHost != host) return "{}"
            val c = this@MainActivity
            return JSONObject()
                .put("phone", phoneAllowed()).put("overlay", CallerOverlay.canShow(c)).put("battery", batteryFree()).put("notify", Push.permitted(c))
                .put("prefs", JSONObject().put("caller", Prefs.caller(c)).put("after", Prefs.after(c)).put("outgoing", Prefs.outgoing(c))
                    .put("silent", Prefs.silent(c)).put("sound", Prefs.sound(c)))
                .toString()
        }
        @JavascriptInterface fun setPref(key: String, value: String) { if (pageHost == host) Prefs.set(this@MainActivity, key, value) }
        @JavascriptInterface fun askPhone() {
            if (pageHost != host) return
            runOnUiThread { askPhone.launch(arrayOf(Manifest.permission.READ_PHONE_STATE, Manifest.permission.READ_CALL_LOG)) }
        }
        @JavascriptInterface fun askOverlay() {
            if (pageHost != host || Build.VERSION.SDK_INT < 23) return
            runOnUiThread { open(Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:$packageName"))) }
        }
        @SuppressLint("BatteryLife")
        @JavascriptInterface fun askBattery() {
            if (pageHost != host || Build.VERSION.SDK_INT < 23) return
            runOnUiThread { open(Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:$packageName"))) }
        }
        @JavascriptInterface fun askNotify() {
            if (pageHost != host) return
            runOnUiThread {
                if (Build.VERSION.SDK_INT >= 33) askNotify.launch(Manifest.permission.POST_NOTIFICATIONS)
                else open(Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, packageName))
            }
        }
        @JavascriptInterface fun testPopup() { if (pageHost == host) CallerOverlay.show(this@MainActivity, "test", "ring") }
        @JavascriptInterface fun previewSound(name: String) { if (pageHost == host) Sound.play(this@MainActivity, name) }
        /** The admin page's new-order sound, while the app is open. */
        @JavascriptInterface fun playOrderSound() { if (pageHost == host) Sound.play(this@MainActivity) }

        @JavascriptInterface fun print() {
            if (pageHost != host) return
            runOnUiThread {
                val pm = getSystemService(PrintManager::class.java)
                pm.print("DC Admin – ${web.title}", web.createPrintDocumentAdapter("dc-admin"), PrintAttributes.Builder().build())
            }
        }

        @JavascriptInterface fun saveFile(name: String, mime: String, b64: String) {
            if (pageHost != host) return // only the admin may save files
            try {
                val bytes = Base64.decode(b64, Base64.DEFAULT)
                val safe = name.replace(Regex("[\\\\/:*?\"<>|]"), "_").ifBlank { "download" }
                if (Build.VERSION.SDK_INT >= 29) {
                    val v = ContentValues().apply {
                        put(MediaStore.Downloads.DISPLAY_NAME, safe)
                        put(MediaStore.Downloads.MIME_TYPE, mime)
                        put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS)
                    }
                    val uri = contentResolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v) ?: throw Exception("no uri")
                    contentResolver.openOutputStream(uri)?.use { it.write(bytes) }
                } else {
                    val f = java.io.File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS), safe)
                    f.writeBytes(bytes)
                }
                runOnUiThread { toast("Saved to Downloads: $safe") }
            } catch (e: Exception) { runOnUiThread { toast("Couldn't save") } }
        }
    }

    // ---------------------------------------------------------------- offline screen

    private fun offlineView(): View = LinearLayout(this).apply {
        orientation = LinearLayout.VERTICAL
        gravity = android.view.Gravity.CENTER
        setBackgroundColor(0xFFF7F8FA.toInt())
        visibility = View.GONE
        val pad = (24 * resources.displayMetrics.density).toInt()
        setPadding(pad, pad, pad, pad)
        addView(TextView(context).apply { text = "No internet connection"; textSize = 18f; setTextColor(0xFF101828.toInt()); gravity = android.view.Gravity.CENTER })
        addView(TextView(context).apply { text = "Check your connection and try again."; textSize = 14f; setTextColor(0xFF667085.toInt()); gravity = android.view.Gravity.CENTER; setPadding(0, pad / 3, 0, pad) })
        addView(Button(context).apply {
            text = "Try again"
            setOnClickListener { this@apply.isEnabled = true; offline.visibility = View.GONE; web.reload() }
        })
    }

    private fun toast(s: String) = Toast.makeText(this, s, Toast.LENGTH_SHORT).show()
    private fun open(i: Intent) = try { startActivity(i) } catch (_: Exception) { toast("Couldn't open the phone's settings") }

    companion object {
        // window.print() → Android print dialog (invoices, labels).
        private const val INJECT = "(function(){if(window.__dcApp)return;window.__dcApp=1;window.print=function(){DCApp.print()};})()"
    }
}
