package com.dreamcomfort.admin.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.Logout
import androidx.compose.material.icons.automirrored.outlined.Undo
import androidx.compose.material.icons.outlined.BarChart
import androidx.compose.material.icons.outlined.Badge
import androidx.compose.material.icons.outlined.Category
import androidx.compose.material.icons.outlined.Chat
import androidx.compose.material.icons.outlined.ChevronRight
import androidx.compose.material.icons.outlined.Engineering
import androidx.compose.material.icons.outlined.Groups
import androidx.compose.material.icons.outlined.Home
import androidx.compose.material.icons.outlined.Inventory2
import androidx.compose.material.icons.outlined.Language
import androidx.compose.material.icons.outlined.Layers
import androidx.compose.material.icons.outlined.LocalOffer
import androidx.compose.material.icons.outlined.LocalShipping
import androidx.compose.material.icons.outlined.Map
import androidx.compose.material.icons.outlined.MarkEmailRead
import androidx.compose.material.icons.outlined.MonitorHeart
import androidx.compose.material.icons.outlined.NotificationsActive
import androidx.compose.material.icons.outlined.People
import androidx.compose.material.icons.outlined.Print
import androidx.compose.material.icons.outlined.RemoveShoppingCart
import androidx.compose.material.icons.outlined.Schedule
import androidx.compose.material.icons.outlined.Sms
import androidx.compose.material.icons.outlined.StarOutline
import androidx.compose.material.icons.outlined.SupportAgent
import androidx.compose.material.icons.outlined.Translate
import androidx.compose.material.icons.outlined.Tune
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.dreamcomfort.admin.BuildConfig
import com.dreamcomfort.admin.MainActivity
import com.dreamcomfort.admin.data.Api
import com.dreamcomfort.admin.push.Push
import com.dreamcomfort.admin.ui.Avatar
import com.dreamcomfort.admin.ui.DCCard
import com.dreamcomfort.admin.ui.Divider
import com.dreamcomfort.admin.ui.IconBadge
import com.dreamcomfort.admin.ui.Nav
import com.dreamcomfort.admin.ui.Pill
import com.dreamcomfort.admin.ui.SectionLabel
import com.dreamcomfort.admin.ui.TopBar
import com.dreamcomfort.admin.ui.theme.C
import com.dreamcomfort.admin.ui.theme.tone
import kotlinx.coroutines.launch

private data class Tile(val label: String, val icon: ImageVector, val path: String, val tone: String, val managerOk: Boolean = false)
private data class Group(val name: String, val tiles: List<Tile>)

// Every section of the web admin (same groups as its sidebar).
private val GROUPS = listOf(
    Group("OVERVIEW", listOf(
        Tile("Analytics", Icons.Outlined.BarChart, "/admin/analytics", "blue"),
        Tile("Visitor map", Icons.Outlined.Map, "/admin/visitors", "blue"),
        Tile("আজকের কাজ", Icons.Outlined.Schedule, "/admin/today", "blue", managerOk = true),
    )),
    Group("SALES", listOf(
        Tile("Print Station", Icons.Outlined.Print, "/admin/print-station", "green"),
        Tile("Dispatch", Icons.Outlined.LocalShipping, "/admin/dispatch", "green"),
        Tile("Returns", Icons.AutoMirrored.Outlined.Undo, "/admin/returns", "green"),
        Tile("Abandoned carts", Icons.Outlined.RemoveShoppingCart, "/admin/abandoned", "green", managerOk = true),
    )),
    Group("CATALOG", listOf(
        Tile("Products", Icons.Outlined.Inventory2, "/admin/products", "violet"),
        Tile("Categories", Icons.Outlined.Category, "/admin/categories", "violet"),
        Tile("Coupons", Icons.Outlined.LocalOffer, "/admin/coupons", "violet"),
        Tile("Reviews", Icons.Outlined.StarOutline, "/admin/reviews", "violet"),
        Tile("AI Translate", Icons.Outlined.Translate, "/admin/translate", "violet"),
    )),
    Group("STOREFRONT", listOf(
        Tile("Home Page", Icons.Outlined.Home, "/admin/home", "cyan"),
        Tile("Landing", Icons.Outlined.Layers, "/admin/landing", "cyan"),
    )),
    Group("CUSTOMERS", listOf(
        Tile("Customers", Icons.Outlined.People, "/admin/customers", "cyan"),
        Tile("Registered", Icons.Outlined.Badge, "/admin/registered", "cyan"),
        Tile("Subscribers", Icons.Outlined.MarkEmailRead, "/admin/subscribers", "cyan"),
    )),
    Group("MESSAGING", listOf(
        Tile("AI Chat Bot", Icons.Outlined.Chat, "/admin/chatbot", "amber"),
        Tile("Support", Icons.Outlined.SupportAgent, "/admin/support", "amber"),
        Tile("SMS", Icons.Outlined.Sms, "/admin/sms", "amber"),
        Tile("Reminder", Icons.Outlined.NotificationsActive, "/admin/reminders", "amber"),
    )),
    Group("TEAM", listOf(
        Tile("Workers", Icons.Outlined.Engineering, "/admin/workers", "gray"),
        Tile("Team", Icons.Outlined.Groups, "/admin/team", "gray"),
    )),
    Group("SYSTEM", listOf(
        Tile("Tracking Health", Icons.Outlined.MonitorHeart, "/admin/tracking", "gray"),
        Tile("Settings", Icons.Outlined.Tune, "/admin/settings", "gray"),
    )),
)

@Composable
fun MoreScreen(go: Nav, activity: MainActivity) {
    val s = Api.session
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    var askLogout by remember { mutableStateOf(false) }
    val owner = s.isOwner

    Column(Modifier.fillMaxSize()) {
        TopBar("More")
        LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(12.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            item {
                DCCard {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Avatar("DC", tone("blue"), 48.dp)
                        Column(Modifier.weight(1f).padding(start = 12.dp)) {
                            Text(if (owner) "Dream Comfort" else s.name, fontSize = 16.sp, fontWeight = FontWeight.Bold)
                            Text(s.email, color = C.muted, fontSize = 13.sp)
                        }
                        Pill(if (owner) "Owner" else "Manager", tone(if (owner) "green" else "blue"))
                    }
                }
            }
            GROUPS.forEach { g ->
                val tiles = if (owner) g.tiles else g.tiles.filter { it.managerOk }
                if (tiles.isEmpty()) return@forEach
                item { SectionLabel(g.name) }
                item {
                    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        tiles.chunked(4).forEach { row ->
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                row.forEach { t -> TileView(t, Modifier.weight(1f)) { go.web(t.path, t.label) } }
                                repeat(4 - row.size) { Spacer(Modifier.weight(1f)) }
                            }
                        }
                    }
                }
            }
            item { SectionLabel("APP") }
            item {
                DCCard(padding = 0.dp) {
                    Column {
                        Row(Modifier.fillMaxWidth().padding(16.dp), verticalAlignment = Alignment.CenterVertically) {
                            Column(Modifier.weight(1f)) {
                                Text("এই ফোনে লগইন করা আছে", fontWeight = FontWeight.SemiBold, fontSize = 14.sp)
                                Text("Log out না করা পর্যন্ত আর পাসওয়ার্ড চাইবে না", color = C.muted, fontSize = 12.5.sp)
                            }
                            Pill("Always", tone("green"))
                        }
                        Divider()
                        Row(Modifier.fillMaxWidth().clickable { go.tab("alerts") }.padding(16.dp), verticalAlignment = Alignment.CenterVertically) {
                            Text("পুশ নোটিফিকেশন", fontWeight = FontWeight.SemiBold, fontSize = 14.sp, modifier = Modifier.weight(1f))
                            Text(if (!Push.available(ctx)) "সেটআপ বাকি" else if (Push.permitted(ctx)) "চালু" else "বন্ধ", color = C.muted, fontSize = 13.sp)
                            Icon(Icons.Outlined.ChevronRight, null, tint = C.faint)
                        }
                        Divider()
                        Row(Modifier.fillMaxWidth().clickable { go.web("/admin", "Web admin") }.padding(16.dp), verticalAlignment = Alignment.CenterVertically) {
                            Icon(Icons.Outlined.Language, null, tint = C.text2)
                            Text("  পুরো ওয়েব admin খুলুন", fontWeight = FontWeight.SemiBold, fontSize = 14.sp, modifier = Modifier.weight(1f))
                            Icon(Icons.Outlined.ChevronRight, null, tint = C.faint)
                        }
                    }
                }
            }
            item {
                Row(
                    Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(Color.White).clickable { askLogout = true }.padding(16.dp),
                    horizontalArrangement = Arrangement.Center, verticalAlignment = Alignment.CenterVertically,
                ) {
                    Icon(Icons.AutoMirrored.Outlined.Logout, null, tint = C.red)
                    Text("  Log out", color = C.red, fontWeight = FontWeight.Bold)
                }
            }
            item { Text("DC Admin v${BuildConfig.VERSION_NAME}", color = C.faint, fontSize = 12.sp, textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth().padding(8.dp)) }
        }
    }

    if (askLogout) AlertDialog(
        onDismissRequest = { askLogout = false },
        title = { Text("Log out করবেন?") },
        text = { Text("এই ফোনে আর নোটিফিকেশন আসবে না, আবার লগইন করতে হবে।") },
        confirmButton = { TextButton(onClick = {
            askLogout = false
            scope.launch {
                try { Push.unregister(ctx) } catch (_: Exception) { }
                android.webkit.CookieManager.getInstance().removeAllCookies(null)
                Api.session.clear()
            }
        }) { Text("Log out", color = C.red) } },
        dismissButton = { TextButton(onClick = { askLogout = false }) { Text("থাক") } },
        containerColor = Color.White,
    )
}

@Composable
private fun TileView(t: Tile, modifier: Modifier, onClick: () -> Unit) {
    Column(
        modifier.aspectRatio(0.92f).clip(RoundedCornerShape(14.dp)).background(Color.White).clickable(onClick = onClick).padding(6.dp),
        horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.Center,
    ) {
        IconBadge(t.icon, tone(t.tone), 36.dp)
        Spacer(Modifier.height(7.dp))
        Text(t.label, fontSize = 11.5.sp, fontWeight = FontWeight.SemiBold, textAlign = TextAlign.Center, lineHeight = 14.sp, maxLines = 2)
    }
}
