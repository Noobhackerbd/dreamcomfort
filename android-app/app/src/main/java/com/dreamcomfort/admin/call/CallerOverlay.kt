package com.dreamcomfort.admin.call

import android.annotation.SuppressLint
import android.app.AlarmManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.graphics.PixelFormat
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.view.ContextThemeWrapper
import android.view.Gravity
import android.view.WindowManager
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import com.dreamcomfort.admin.BuildConfig
import com.dreamcomfort.admin.MainActivity
import org.json.JSONObject

/**
 * The order card that floats over the phone's call screen. It is the admin page
 * /admin/caller (same login cookie as the app), shown in a small overlay window. The page
 * sizes the window (DCCaller.layout) once it knows the number has an order; with no order it
 * closes itself, so nothing ever shows for other callers.
 */
object CallerOverlay {
    private val main = Handler(Looper.getMainLooper())
    private val base = BuildConfig.BASE_URL
    private val host = Uri.parse(base).host ?: ""
    private var web: WebView? = null
    private var params: WindowManager.LayoutParams? = null
    private var shown = false
    private val giveUp = Runnable { if (!shown) hide() }

    fun canShow(ctx: Context) = Build.VERSION.SDK_INT < 23 || Settings.canDrawOverlays(ctx)

    /** mode: ring (call coming / on call), ended (answered call over), noanswer (outgoing, not picked up). */
    fun show(ctx: Context, phone: String, mode: String, dir: String = "in", seconds: Int = 0) {
        val app = ctx.applicationContext
        if (!canShow(app)) return
        main.post { load(app, "/admin/caller?phone=${Uri.encode(phone)}&mode=$mode&dir=$dir&sec=$seconds") }
    }

    fun hide() = main.post {
        val w = web ?: return@post
        try { (w.context.getSystemService(Context.WINDOW_SERVICE) as WindowManager).removeView(w) } catch (_: Exception) { }
        try { w.destroy() } catch (_: Exception) { }
        web = null; params = null; shown = false
        CookieManager.getInstance().flush()
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun load(app: Context, path: String) {
        val wm = app.getSystemService(Context.WINDOW_SERVICE) as WindowManager
        main.removeCallbacks(giveUp)
        var w = web
        if (w == null) {
            w = WebView(ContextThemeWrapper(app, android.R.style.Theme_Material_Light_NoActionBar))
            w.setBackgroundColor(Color.TRANSPARENT)
            w.isVerticalScrollBarEnabled = false
            w.settings.apply {
                javaScriptEnabled = true
                domStorageEnabled = true
                mediaPlaybackRequiresUserGesture = true
                allowFileAccess = false
                userAgentString = "$userAgentString DCAdminApp/${BuildConfig.VERSION_NAME} DCCaller"
            }
            w.addJavascriptInterface(Bridge(app), "DCCaller")
            w.webViewClient = object : WebViewClient() {
                override fun shouldOverrideUrlLoading(view: WebView, req: WebResourceRequest): Boolean {
                    // Only the card itself; any other page (e.g. signed out → login) closes it.
                    if (!allowed(req.url)) { hide(); return true }
                    return false
                }
                override fun onPageFinished(view: WebView, url: String) { if (!allowed(Uri.parse(url))) hide() }
                override fun onReceivedError(view: WebView, req: WebResourceRequest, err: WebResourceError) { if (req.isForMainFrame) hide() }
            }
            val type = if (Build.VERSION.SDK_INT >= 26) WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
            else @Suppress("DEPRECATION") WindowManager.LayoutParams.TYPE_PHONE
            val p = WindowManager.LayoutParams(
                WindowManager.LayoutParams.MATCH_PARENT, dp(app, 640), type,
                // Invisible and untouchable until the page says it has an order to show.
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE or
                    WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL,
                PixelFormat.TRANSLUCENT,
            ).apply { gravity = Gravity.TOP; y = statusBar(app) }
            w.alpha = 0f
            try { wm.addView(w, p) } catch (_: Exception) { try { w.destroy() } catch (_: Exception) { }; return }
            web = w; params = p; shown = false
        } else {
            shown = false
            w.alpha = 0f
        }
        w.loadUrl(base + path)
        main.postDelayed(giveUp, 20_000) // slow network / no order → never hang around
    }

    private fun allowed(u: Uri) = u.host == host && (u.path ?: "").startsWith("/admin/caller")

    private fun dp(ctx: Context, v: Int) = (v * ctx.resources.displayMetrics.density).toInt()
    @SuppressLint("InternalInsetResource", "DiscouragedApi")
    private fun statusBar(ctx: Context): Int {
        val id = ctx.resources.getIdentifier("status_bar_height", "dimen", "android")
        return if (id > 0) ctx.resources.getDimensionPixelSize(id) else dp(ctx, 24)
    }

    /** window.DCCaller — called from the card page (on a binder thread). */
    private class Bridge(private val app: Context) {
        @JavascriptInterface fun layout(json: String) = main.post {
            val w = web ?: return@post
            val p = params ?: return@post
            val j = try { JSONObject(json) } catch (e: Exception) { return@post }
            val bottom = j.optString("g") == "bottom"
            val h = j.optInt("h", 0)
            p.gravity = if (bottom) Gravity.BOTTOM else Gravity.TOP
            p.y = if (bottom) 0 else statusBar(app)
            p.height = if (h > 0) dp(app, h) else WindowManager.LayoutParams.WRAP_CONTENT
            var f = WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL
            if (!j.optBoolean("focus", false)) f = f or WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
            p.flags = f
            p.softInputMode = WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE
            try { (app.getSystemService(Context.WINDOW_SERVICE) as WindowManager).updateViewLayout(w, p) } catch (_: Exception) { }
            if (!shown) { shown = true; w.animate().alpha(1f).setDuration(160).start() }
        }

        @JavascriptInterface fun close() = hide()

        /** Open an admin page in the app (allowed from the background: the app may draw overlays). */
        @JavascriptInterface fun open(path: String) {
            if (!path.startsWith("/admin")) return
            main.post {
                try {
                    app.startActivity(Intent(app, MainActivity::class.java).putExtra("url", path)
                        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP))
                } catch (_: Exception) { }
                hide()
            }
        }

        /** "Call back" → a reminder notification at that time. */
        @JavascriptInterface fun remind(at: Long, text: String, path: String) {
            if (at < System.currentTimeMillis() || !path.startsWith("/admin")) return
            Reminders.schedule(app, at, text.take(120), path)
        }
    }
}

/** Phone reminders set from the call card ("Call back in 1 hour"). */
object Reminders {
    fun schedule(ctx: Context, at: Long, text: String, path: String) {
        val i = Intent(ctx, ReminderReceiver::class.java).putExtra("text", text).putExtra("url", path)
        val pi = PendingIntent.getBroadcast(ctx, (at / 1000).toInt(), i, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        val am = ctx.getSystemService(AlarmManager::class.java) ?: return
        try {
            if (Build.VERSION.SDK_INT >= 31 && !am.canScheduleExactAlarms()) am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi)
            else am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi)
        } catch (_: SecurityException) { am.set(AlarmManager.RTC_WAKEUP, at, pi) }
    }
}
