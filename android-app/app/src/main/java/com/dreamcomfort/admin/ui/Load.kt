package com.dreamcomfort.admin.ui

import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner as LifecycleOwnerLocal
import androidx.lifecycle.repeatOnLifecycle
import kotlinx.coroutines.delay

/** Data for one screen: shows the last good data while refreshing, never a blank screen. */
@Stable
class Loaded<T> {
    var data by mutableStateOf<T?>(null)
    var error by mutableStateOf<String?>(null)
    var loading by mutableStateOf(true)
    var refreshing by mutableStateOf(false)
    internal var tick by mutableIntStateOf(0)
    fun reload() { tick++ }
}

/**
 * Loads [load] when [key] changes, again when the screen comes back to the front, and every
 * [autoSeconds] while it is open (0 = no auto refresh).
 */
@Composable
fun <T> rememberLoaded(key: Any?, autoSeconds: Int = 0, load: suspend () -> T): Loaded<T> {
    val s = remember(key) { Loaded<T>() }
    val owner = LifecycleOwnerLocal.current
    LaunchedEffect(key, s.tick) {
        if (s.data != null) s.refreshing = true else s.loading = true
        try {
            s.data = load(); s.error = null
        } catch (e: Exception) {
            s.error = e.message ?: "লোড হয়নি"
        } finally {
            s.loading = false; s.refreshing = false
        }
    }
    LaunchedEffect(key) {
        var resumedBefore = false
        owner.lifecycle.repeatOnLifecycle(Lifecycle.State.RESUMED) {
            // Back to the front (not the first time) → refresh quietly.
            if (resumedBefore) { try { s.data = load(); s.error = null } catch (_: Exception) { } }
            resumedBefore = true
            while (autoSeconds > 0) {
                delay(autoSeconds * 1000L)
                try { s.data = load(); s.error = null } catch (_: Exception) { }
            }
        }
    }
    return s
}
