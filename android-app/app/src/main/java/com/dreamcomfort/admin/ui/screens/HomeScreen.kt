package com.dreamcomfort.admin.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.Undo
import androidx.compose.material.icons.outlined.AccessTime
import androidx.compose.material.icons.outlined.Check
import androidx.compose.material.icons.outlined.ChevronRight
import androidx.compose.material.icons.outlined.LocalShipping
import androidx.compose.material.icons.outlined.Notifications
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Text
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.dreamcomfort.admin.data.Api
import com.dreamcomfort.admin.data.Dashboard
import com.dreamcomfort.admin.ui.DCCard
import com.dreamcomfort.admin.ui.Divider
import com.dreamcomfort.admin.ui.ErrorBox
import com.dreamcomfort.admin.ui.IconBadge
import com.dreamcomfort.admin.ui.Loading
import com.dreamcomfort.admin.ui.Nav
import com.dreamcomfort.admin.ui.Pill
import com.dreamcomfort.admin.ui.Segmented
import com.dreamcomfort.admin.ui.ago
import com.dreamcomfort.admin.ui.rememberLoaded
import com.dreamcomfort.admin.ui.taka
import com.dreamcomfort.admin.ui.theme.C
import com.dreamcomfort.admin.ui.theme.statusLabel
import com.dreamcomfort.admin.ui.theme.statusTone
import com.dreamcomfort.admin.ui.theme.tone
import java.time.LocalTime
import java.time.ZoneId

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun HomeScreen(go: Nav) {
    var range by rememberSaveable { mutableStateOf("today") }
    val st = rememberLoaded(range, autoSeconds = 60) { Api.dashboard(range) }
    val hour = LocalTime.now(ZoneId.of("Asia/Dhaka")).hour
    val hello = when (hour) { in 5..11 -> "Good morning"; in 12..16 -> "Good afternoon"; else -> "Good evening" }

    Column(Modifier.fillMaxSize()) {
        Row(Modifier.fillMaxWidth().background(Color.White).padding(start = 16.dp, end = 6.dp, top = 12.dp, bottom = 10.dp), verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.size(40.dp).clip(RoundedCornerShape(12.dp)).background(C.primary), contentAlignment = Alignment.Center) {
                Text("DC", color = Color.White, fontWeight = FontWeight.ExtraBold, fontSize = 15.sp)
            }
            Column(Modifier.weight(1f).padding(start = 12.dp)) {
                Text(hello, color = C.muted, fontSize = 12.5.sp)
                Text("Dream Comfort", fontSize = 17.sp, fontWeight = FontWeight.ExtraBold)
            }
            IconButton(onClick = { go.tab("orders") }) { Icon(Icons.Outlined.Search, "খুঁজুন", tint = C.text2) }
            IconButton(onClick = { go.tab("alerts") }) { Icon(Icons.Outlined.Notifications, "Alerts", tint = C.text2) }
        }
        Box(Modifier.fillMaxWidth().height(1.dp).background(C.border))

        val d = st.data
        when {
            d == null && st.loading -> Loading()
            d == null -> ErrorBox(st.error ?: "লোড হয়নি", onRetry = { st.reload() })
            else -> PullToRefreshBox(isRefreshing = st.refreshing, onRefresh = { st.reload() }, modifier = Modifier.fillMaxSize()) {
                HomeBody(d, range, onRange = { range = it }, go = go)
            }
        }
    }
}

@Composable
internal fun HomeBody(d: Dashboard, range: String, onRange: (String) -> Unit, go: Nav) {
    LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(12.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        item { Segmented(listOf("today" to "Today", "7d" to "7 days", "30d" to "30 days"), range, onRange) }
        item {
            DCCard(onClick = { go.ordersFilter("") }) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text("Orders · " + when (range) { "today" -> "today"; "7d" -> "7 days"; else -> "30 days" }, color = C.muted, fontSize = 13.sp, modifier = Modifier.weight(1f))
                    d.change?.let { c -> Pill((if (c >= 0) "↑ " else "↓ ") + "${kotlin.math.abs(c)}%", tone(if (c >= 0) "green" else "red")) }
                }
                Text("${d.orders}", fontSize = 40.sp, fontWeight = FontWeight.ExtraBold, lineHeight = 42.sp)
                Bars(d.bars)
                Row {
                    Column(Modifier.weight(1f)) { Text("Revenue", color = C.muted, fontSize = 12.sp); Text(taka(d.revenue), fontWeight = FontWeight.Bold, fontSize = 16.sp) }
                    Column(Modifier.weight(1f)) { Text("Confirm rate", color = C.muted, fontSize = 12.sp); Text(d.confirmRate?.let { "$it%" } ?: "—", fontWeight = FontWeight.Bold, fontSize = 16.sp) }
                }
            }
        }
        item {
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                Kpi(Icons.Outlined.AccessTime, "amber", "${d.pending}", "Pending · call now", Modifier.weight(1f)) { go.ordersFilter("pending") }
                Kpi(Icons.Outlined.Check, "blue", "${d.confirmed}", "Confirmed", Modifier.weight(1f)) { go.ordersFilter("confirmed") }
            }
        }
        item {
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                Kpi(Icons.Outlined.LocalShipping, "green", "${d.shippedToday}", "Shipped today", Modifier.weight(1f)) { go.tab("shipping") }
                Kpi(Icons.AutoMirrored.Outlined.Undo, "red", d.returnRate30?.let { "$it%" } ?: "—", "Return rate · 30 days", Modifier.weight(1f)) { go.ordersFilter("returned") }
            }
        }
        val a = d.attention
        val att = buildList {
            if (a.unshippedLate > 0) add(Triple("${a.unshippedLate}টা কনফার্মড অর্ডার ১ দিনের বেশি শিপ হয়নি", "red") { go.tab("shipping") })
            if (a.bookedDue > 0) add(Triple("${a.bookedDue}টা Booked অর্ডারে আজ কল করতে হবে", "violet") { go.ordersFilter("pending") })
            if (a.noEntry > 0) add(Triple("${a.noEntry}টা পার্সেলে কুরিয়ার এন্ট্রি দেয়নি", "amber") { go.web("/admin/dispatch", "Dispatch") })
            if (a.returnsWaiting > 0) add(Triple("${a.returnsWaiting}টা রিটার্ন রিসিভ হয়নি", "orange") { go.web("/admin/returns", "Returns") })
            if (a.support > 0) add(Triple("${a.support}টা সাপোর্ট টিকিট খোলা", "blue") { go.web("/admin/support", "Support") })
            if (a.abandoned > 0) add(Triple("${a.abandoned}টা abandoned লিড", "gray") { go.web("/admin/abandoned", "Abandoned carts") })
        }
        if (att.isNotEmpty()) item {
            DCCard(padding = 0.dp) {
                Text("Needs attention", fontWeight = FontWeight.Bold, fontSize = 15.sp, modifier = Modifier.padding(start = 16.dp, top = 14.dp))
                Column {
                    att.forEachIndexed { i, (text, t, onClick) ->
                        if (i > 0) Divider()
                        Row(Modifier.fillMaxWidth().clickable(onClick = onClick).padding(horizontal = 16.dp, vertical = 13.dp), verticalAlignment = Alignment.CenterVertically) {
                            Box(Modifier.size(8.dp).clip(CircleShape).background(tone(t).fg))
                            Text(text, fontSize = 14.sp, modifier = Modifier.weight(1f).padding(start = 12.dp))
                            Icon(Icons.Outlined.ChevronRight, null, tint = C.faint)
                        }
                    }
                }
            }
        }
        if (d.latest.isNotEmpty()) {
            item { Text("Latest orders", fontWeight = FontWeight.Bold, fontSize = 15.sp, modifier = Modifier.padding(start = 4.dp, top = 4.dp)) }
            items(d.latest, key = { it.id }) { o ->
                DCCard(onClick = { go.order(o.id) }) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Column(Modifier.weight(1f)) {
                            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                Text(o.no, fontWeight = FontWeight.ExtraBold, fontSize = 14.5.sp)
                                Pill(statusLabel(o.status), statusTone(o.status))
                            }
                            Text(o.name, fontSize = 14.sp, fontWeight = FontWeight.SemiBold)
                            Text(o.items.joinToString(", ") { "${it.name} ×${it.qty}" } + (if (o.district.isNotBlank()) " · ${o.district}" else ""), color = C.muted, fontSize = 12.5.sp, maxLines = 1)
                        }
                        Column(horizontalAlignment = Alignment.End) {
                            Text(taka(o.total), fontWeight = FontWeight.ExtraBold, fontSize = 15.sp)
                            Text(ago(o.createdAt), color = C.muted, fontSize = 11.5.sp)
                        }
                    }
                }
            }
        }
        item { Spacer(Modifier.height(8.dp)) }
    }
}

@Composable
private fun Kpi(icon: ImageVector, t: String, value: String, label: String, modifier: Modifier, onClick: () -> Unit) {
    DCCard(modifier = modifier, onClick = onClick) {
        IconBadge(icon, tone(t), 32.dp)
        Column {
            Text(value, fontSize = 24.sp, fontWeight = FontWeight.ExtraBold)
            Text(label, color = C.muted, fontSize = 12.5.sp, maxLines = 1)
        }
    }
}

@Composable
private fun Bars(vals: List<Int>) {
    if (vals.isEmpty()) return
    val max = (vals.maxOrNull() ?: 0).coerceAtLeast(1)
    Row(Modifier.fillMaxWidth().height(56.dp), horizontalArrangement = Arrangement.spacedBy(4.dp), verticalAlignment = Alignment.Bottom) {
        vals.forEachIndexed { i, v ->
            val last = i == vals.lastIndex
            Box(Modifier.weight(1f).fillMaxHeight(), contentAlignment = Alignment.BottomCenter) {
                Box(
                    Modifier.fillMaxWidth().fillMaxHeight((v.toFloat() / max).coerceAtLeast(0.06f))
                        .clip(RoundedCornerShape(4.dp)).background(if (last) C.primary else Color(0xFFC7D7FE)),
                )
            }
        }
    }
}
