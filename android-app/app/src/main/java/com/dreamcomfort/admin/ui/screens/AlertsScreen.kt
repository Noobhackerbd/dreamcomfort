package com.dreamcomfort.admin.ui.screens

import android.content.Intent
import android.os.Build
import android.provider.Settings
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Add
import androidx.compose.material.icons.outlined.Inventory2
import androidx.compose.material.icons.outlined.LocalShipping
import androidx.compose.material.icons.outlined.NotificationsActive
import androidx.compose.material.icons.outlined.NotificationsOff
import androidx.compose.material.icons.outlined.Phone
import androidx.compose.material.icons.outlined.SupportAgent
import androidx.compose.material.icons.outlined.Warning
import androidx.compose.material.icons.automirrored.outlined.Undo
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Text
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.dreamcomfort.admin.MainActivity
import com.dreamcomfort.admin.data.AlertItem
import com.dreamcomfort.admin.data.Api
import com.dreamcomfort.admin.push.Push
import com.dreamcomfort.admin.ui.DCCard
import com.dreamcomfort.admin.ui.Divider
import com.dreamcomfort.admin.ui.ErrorBox
import com.dreamcomfort.admin.ui.GhostButton
import com.dreamcomfort.admin.ui.IconBadge
import com.dreamcomfort.admin.ui.Loading
import com.dreamcomfort.admin.ui.Nav
import com.dreamcomfort.admin.ui.TopBar
import com.dreamcomfort.admin.ui.ago
import com.dreamcomfort.admin.ui.rememberLoaded
import com.dreamcomfort.admin.ui.theme.C
import com.dreamcomfort.admin.ui.theme.tone

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun AlertsScreen(go: Nav, activity: MainActivity) {
    val st = rememberLoaded(Unit, autoSeconds = 45) { Api.alerts() }
    val ctx = LocalContext.current
    val d = st.data
    Column(Modifier.fillMaxSize()) {
        TopBar("Alerts")
        when {
            d == null && st.loading -> Loading()
            d == null -> ErrorBox(st.error ?: "লোড হয়নি", onRetry = { st.reload() })
            else -> PullToRefreshBox(isRefreshing = st.refreshing, onRefresh = { st.reload() }, modifier = Modifier.fillMaxSize()) {
                LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(12.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    item {
                        val available = Push.available(ctx)
                        val permitted = Push.permitted(ctx)
                        DCCard {
                            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                                IconBadge(if (available && permitted) Icons.Outlined.NotificationsActive else Icons.Outlined.NotificationsOff, tone(if (available && permitted) "green" else "amber"))
                                Column(Modifier.weight(1f)) {
                                    Text(
                                        when { !available -> "পুশ নোটিফিকেশন এখনো সেটআপ হয়নি"; !permitted -> "নোটিফিকেশন বন্ধ আছে"; else -> "নতুন অর্ডারে সাথে সাথে নোটিফিকেশন আসবে" },
                                        fontWeight = FontWeight.Bold, fontSize = 14.sp,
                                    )
                                    Text(
                                        when { !available -> "Firebase যোগ করলে অ্যাপ বন্ধ থাকলেও অর্ডার এলে শব্দ হবে।"; !permitted -> "চালু করতে নিচের বাটন চাপুন।"; else -> "শব্দ বা ভাইব্রেশন বদলাতে: নোটিফিকেশন সেটিংস।" },
                                        color = C.muted, fontSize = 12.5.sp,
                                    )
                                }
                            }
                            if (available) GhostButton(if (permitted) "নোটিফিকেশন সেটিংস" else "নোটিফিকেশন চালু করুন", onClick = {
                                if (!permitted) activity.afterSignIn()
                                if (Build.VERSION.SDK_INT >= 26 && permitted) ctx.startActivity(Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, ctx.packageName))
                            }, height = 38.dp)
                        }
                    }
                    val waiting = d.items.filter { it.kind != "order" }
                    if (waiting.isNotEmpty()) item {
                        DCCard(padding = 0.dp) {
                            Text("কাজ বাকি", color = C.muted, fontSize = 13.sp, fontWeight = FontWeight.Bold, modifier = Modifier.padding(start = 16.dp, top = 12.dp))
                            Column { waiting.forEachIndexed { i, a -> if (i > 0) Divider(); AlertRow(a, go) } }
                        }
                    }
                    val orders = d.items.filter { it.kind == "order" }
                    if (orders.isNotEmpty()) item {
                        DCCard(padding = 0.dp) {
                            Text("সর্বশেষ অর্ডার", color = C.muted, fontSize = 13.sp, fontWeight = FontWeight.Bold, modifier = Modifier.padding(start = 16.dp, top = 12.dp))
                            Column { orders.forEachIndexed { i, a -> if (i > 0) Divider(); AlertRow(a, go) } }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun AlertRow(a: AlertItem, go: Nav) {
    val icon = when (a.kind) {
        "order" -> Icons.Outlined.Add; "booked" -> Icons.Outlined.Phone; "late", "no_entry" -> Icons.Outlined.LocalShipping
        "returns" -> Icons.AutoMirrored.Outlined.Undo; "support" -> Icons.Outlined.SupportAgent; "stock" -> Icons.Outlined.Inventory2
        else -> Icons.Outlined.Warning
    }
    Row(
        Modifier.fillMaxWidth().clickable {
            when {
                a.orderId != null -> go.order(a.orderId)
                a.kind == "late" -> go.tab("shipping")
                a.kind == "no_entry" -> go.web("/admin/dispatch", "Dispatch")
                a.kind == "returns" -> go.web("/admin/returns", "Returns")
                a.kind == "support" -> go.web("/admin/support", "Support")
                a.kind == "stock" -> go.web("/admin/products", "Products")
            }
        }.padding(horizontal = 16.dp, vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        IconBadge(icon, tone(a.tone), 34.dp)
        Column(Modifier.weight(1f)) {
            Text(a.title, fontWeight = FontWeight.SemiBold, fontSize = 14.sp)
            if (a.body.isNotBlank()) Text(a.body, color = C.muted, fontSize = 12.5.sp)
        }
        if (a.at != null) Text(ago(a.at), color = C.muted, fontSize = 11.5.sp)
    }
}
