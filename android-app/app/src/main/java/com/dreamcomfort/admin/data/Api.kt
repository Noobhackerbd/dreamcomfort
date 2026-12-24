package com.dreamcomfort.admin.data

import com.dreamcomfort.admin.BuildConfig
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import okhttp3.ConnectionPool
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.IOException
import java.net.URLEncoder
import java.util.concurrent.TimeUnit

class ApiException(message: String, val code: Int = 0) : Exception(message)

/**
 * Talks to the website's /api/app/…. One HTTP client for the whole app (kept-alive connections,
 * so screens load fast), automatic token refresh, and one retry after a 401.
 */
object Api {
    lateinit var session: Session

    val json = Json { ignoreUnknownKeys = true; explicitNulls = false; coerceInputValues = true; isLenient = true }
    private val JSON_TYPE = "application/json; charset=utf-8".toMediaType()
    private val refreshLock = Mutex()

    val http: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(40, TimeUnit.SECONDS)
        .connectionPool(ConnectionPool(5, 5, TimeUnit.MINUTES))
        .retryOnConnectionFailure(true)
        .build()

    private val base = BuildConfig.BASE_URL

    fun enc(s: String): String = URLEncoder.encode(s, "UTF-8")

    // ---------------------------------------------------------------- auth

    suspend fun login(email: String, password: String): LoginResponse = withContext(Dispatchers.IO) {
        val body = buildJsonObject { put("email", email.trim()); put("password", password) }.toString()
        val req = Request.Builder().url("$base/api/app/login").post(body.toRequestBody(JSON_TYPE)).build()
        val res = try { http.newCall(req).execute() } catch (e: IOException) { throw ApiException("ইন্টারনেট সংযোগ নেই।") }
        res.use {
            val txt = it.body?.string().orEmpty()
            val r = try { json.decodeFromString(LoginResponse.serializer(), txt) } catch (e: Exception) { LoginResponse(error = "সার্ভার থেকে ঠিক উত্তর আসেনি (${it.code})।") }
            if (r.ok && r.session != null) session.save(r.session, r.user, r.cookieName)
            r
        }
    }

    /** A fresh access token when the current one is about to run out. Safe to call often. */
    suspend fun ensureFresh(force: Boolean = false): Boolean = refreshLock.withLock {
        val now = System.currentTimeMillis() / 1000
        if (!force && session.accessToken != null && session.expiresAt - now > 300) return@withLock true
        val rt = session.refreshToken ?: return@withLock false
        withContext(Dispatchers.IO) {
            val body = buildJsonObject { put("refreshToken", rt) }.toString()
            val req = Request.Builder().url("$base/api/app/refresh").post(body.toRequestBody(JSON_TYPE)).build()
            try {
                http.newCall(req).execute().use { res ->
                    val txt = res.body?.string().orEmpty()
                    if (res.code == 401 || res.code == 403) { session.clear(); return@withContext false }
                    val r = json.decodeFromString(LoginResponse.serializer(), txt)
                    if (r.ok && r.session != null) { session.save(r.session, r.user, r.cookieName); true } else false
                }
            } catch (e: Exception) {
                false // offline: keep the session, try again next time
            }
        }
    }

    /** Signed-in session that a web page (WebView) can use, as Supabase's cookie value. */
    fun webCookieValue(): String? {
        val at = session.accessToken ?: return null
        val rt = session.refreshToken ?: return null
        val now = System.currentTimeMillis() / 1000
        val obj = buildJsonObject {
            put("access_token", at)
            put("token_type", "bearer")
            put("expires_in", (session.expiresAt - now).coerceAtLeast(0))
            put("expires_at", session.expiresAt)
            put("refresh_token", rt)
            put("user", buildJsonObject { put("email", session.email); put("aud", "authenticated"); put("role", "authenticated") })
        }.toString()
        val b64 = android.util.Base64.encodeToString(obj.toByteArray(), android.util.Base64.URL_SAFE or android.util.Base64.NO_WRAP or android.util.Base64.NO_PADDING)
        return "base64-$b64"
    }

    // ---------------------------------------------------------------- requests

    private suspend fun call(method: String, path: String, body: String? = null, retry: Boolean = true): String {
        ensureFresh()
        val token = session.accessToken ?: throw ApiException("আবার লগইন করুন।", 401)
        val res = withContext(Dispatchers.IO) {
            val rb = Request.Builder().url("$base$path").header("Authorization", "Bearer $token")
            when (method) {
                "POST" -> rb.post((body ?: "{}").toRequestBody(JSON_TYPE))
                "DELETE" -> rb.delete((body ?: "{}").toRequestBody(JSON_TYPE))
                else -> rb.get()
            }
            try {
                http.newCall(rb.build()).execute().use { it.code to it.body?.string().orEmpty() }
            } catch (e: IOException) {
                throw ApiException("ইন্টারনেট সংযোগ নেই। আবার চেষ্টা করুন।")
            }
        }
        if (res.first == 401 && retry) {
            if (ensureFresh(force = true)) return call(method, path, body, retry = false)
            throw ApiException("আবার লগইন করুন।", 401)
        }
        if (res.first >= 500) throw ApiException("সার্ভারে সমস্যা (${res.first})। একটু পরে চেষ্টা করুন।", res.first)
        return res.second
    }

    suspend fun dashboard(range: String): Dashboard =
        json.decodeFromString(Dashboard.serializer(), call("GET", "/api/app/dashboard?range=$range"))

    suspend fun orders(status: String, q: String, page: Int): OrdersResponse =
        json.decodeFromString(OrdersResponse.serializer(), call("GET", "/api/app/orders?status=${enc(status)}&q=${enc(q)}&page=$page"))

    suspend fun order(id: String): OrderDetailResponse =
        json.decodeFromString(OrderDetailResponse.serializer(), call("GET", "/api/app/orders/${enc(id)}"))

    suspend fun action(id: String, body: JsonObject): ActionResponse {
        val txt = call("POST", "/api/app/orders/${enc(id)}", body.toString())
        return try { json.decodeFromString(ActionResponse.serializer(), txt) } catch (e: Exception) { ActionResponse(error = "উত্তর পড়া যায়নি।") }
    }

    suspend fun shipping(d: String?): ShippingResponse =
        json.decodeFromString(ShippingResponse.serializer(), call("GET", "/api/app/shipping" + (d?.let { "?d=$it" } ?: "")))

    suspend fun alerts(): AlertsResponse =
        json.decodeFromString(AlertsResponse.serializer(), call("GET", "/api/app/alerts"))

    suspend fun registerPush(token: String, device: String) {
        call("POST", "/api/app/push", buildJsonObject { put("token", token); put("device", device) }.toString())
    }

    suspend fun unregisterPush(token: String) {
        try { call("DELETE", "/api/app/push", buildJsonObject { put("token", token) }.toString()) } catch (_: Exception) { }
    }
}
