package com.dreamcomfort.admin.ui

import androidx.compose.animation.EnterTransition
import androidx.compose.animation.ExitTransition
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Description
import androidx.compose.material.icons.outlined.Home
import androidx.compose.material.icons.outlined.LocalShipping
import androidx.compose.material.icons.outlined.Menu
import androidx.compose.material.icons.outlined.Notifications
import androidx.compose.material3.Icon
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.NavigationBarItemDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.navigation.NavType
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.rememberNavController
import androidx.navigation.navArgument
import com.dreamcomfort.admin.MainActivity
import com.dreamcomfort.admin.data.Api
import com.dreamcomfort.admin.ui.screens.AlertsScreen
import com.dreamcomfort.admin.ui.screens.HomeScreen
import com.dreamcomfort.admin.ui.screens.LoginScreen
import com.dreamcomfort.admin.ui.screens.MoreScreen
import com.dreamcomfort.admin.ui.screens.OrderDetailScreen
import com.dreamcomfort.admin.ui.screens.OrdersScreen
import com.dreamcomfort.admin.ui.screens.ShippingScreen
import com.dreamcomfort.admin.ui.screens.WebScreen
import com.dreamcomfort.admin.ui.theme.C

/** Where to go from any screen. */
class Nav(
    val order: (String) -> Unit,
    val web: (path: String, title: String) -> Unit,
    val tab: (String) -> Unit,
    val ordersFilter: (String) -> Unit,
    val back: () -> Unit,
)

@Composable
fun AppRoot(activity: MainActivity) {
    val signedIn by Api.session.signedIn.collectAsState()
    val nav = rememberNavController()
    var tab by rememberSaveable { mutableStateOf("home") }
    var ordersStatus by rememberSaveable { mutableStateOf("") }

    val go = Nav(
        order = { id -> nav.navigate("order/$id") { launchSingleTop = true } },
        web = { path, title -> nav.navigate("web?path=${Api.enc(path)}&title=${Api.enc(title)}") },
        tab = { t -> tab = t; nav.popBackStack("main", inclusive = false) },
        ordersFilter = { s -> ordersStatus = s; tab = "orders"; nav.popBackStack("main", inclusive = false) },
        back = { nav.popBackStack() },
    )

    // Signed out (Log out, or the session ended on the website) → login screen.
    LaunchedEffect(signedIn) {
        if (!signedIn) nav.navigate("login") { popUpTo(0) { inclusive = true } }
    }
    // Notification tap → that order.
    val pending by activity.openOrder.collectAsState()
    LaunchedEffect(pending, signedIn) {
        val id = pending
        if (id != null && signedIn) { activity.openOrder.value = null; go.order(id) }
    }

    Box(Modifier.fillMaxSize().background(C.bg)) {
        NavHost(
            navController = nav,
            startDestination = if (signedIn) "main" else "login",
            enterTransition = { fadeIn() }, exitTransition = { fadeOut() },
            popEnterTransition = { EnterTransition.None }, popExitTransition = { ExitTransition.None },
        ) {
            composable("login") {
                LoginScreen(onDone = {
                    activity.afterSignIn()
                    nav.navigate("main") { popUpTo("login") { inclusive = true } }
                })
            }
            composable("main") {
                MainTabs(tab = tab, onTab = { tab = it }, ordersStatus = ordersStatus, onOrdersStatus = { ordersStatus = it }, go = go, activity = activity)
            }
            composable("order/{id}", arguments = listOf(navArgument("id") { type = NavType.StringType })) { e ->
                Column(Modifier.fillMaxSize().windowInsetsPadding(WindowInsets.statusBars).windowInsetsPadding(WindowInsets.navigationBars)) {
                    OrderDetailScreen(id = e.arguments?.getString("id").orEmpty(), go = go)
                }
            }
            composable(
                "web?path={path}&title={title}",
                arguments = listOf(navArgument("path") { type = NavType.StringType; defaultValue = "/admin" }, navArgument("title") { type = NavType.StringType; defaultValue = "" }),
            ) { e ->
                Column(Modifier.fillMaxSize().windowInsetsPadding(WindowInsets.statusBars).windowInsetsPadding(WindowInsets.navigationBars)) {
                    WebScreen(path = e.arguments?.getString("path") ?: "/admin", title = e.arguments?.getString("title").orEmpty(), go = go)
                }
            }
        }
    }
}

private data class TabDef(val key: String, val label: String, val icon: androidx.compose.ui.graphics.vector.ImageVector)
private val TABS = listOf(
    TabDef("home", "Home", Icons.Outlined.Home),
    TabDef("orders", "Orders", Icons.Outlined.Description),
    TabDef("shipping", "Shipping", Icons.Outlined.LocalShipping),
    TabDef("alerts", "Alerts", Icons.Outlined.Notifications),
    TabDef("more", "More", Icons.Outlined.Menu),
)

@Composable
private fun MainTabs(tab: String, onTab: (String) -> Unit, ordersStatus: String, onOrdersStatus: (String) -> Unit, go: Nav, activity: MainActivity) {
    Column(Modifier.fillMaxSize().windowInsetsPadding(WindowInsets.statusBars)) {
        Box(Modifier.weight(1f)) {
            when (tab) {
                "home" -> HomeScreen(go)
                "orders" -> OrdersScreen(go, status = ordersStatus, onStatus = onOrdersStatus)
                "shipping" -> ShippingScreen(go)
                "alerts" -> AlertsScreen(go, activity)
                else -> MoreScreen(go, activity)
            }
        }
        NavigationBar(containerColor = Color.White, tonalElevation = 0.dp) {
            TABS.forEach { t ->
                NavigationBarItem(
                    selected = tab == t.key,
                    onClick = { onTab(t.key) },
                    icon = { Icon(t.icon, null) },
                    label = { Text(t.label, fontSize = 11.sp, fontWeight = if (tab == t.key) FontWeight.Bold else FontWeight.SemiBold) },
                    colors = NavigationBarItemDefaults.colors(
                        selectedIconColor = C.primary, selectedTextColor = C.primary, indicatorColor = C.primarySoft,
                        unselectedIconColor = C.muted, unselectedTextColor = C.muted,
                    ),
                )
            }
        }
    }
}
