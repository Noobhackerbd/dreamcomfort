package com.dreamcomfort.admin.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.QrCodeScanner
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Text
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.dreamcomfort.admin.data.Api
import com.dreamcomfort.admin.data.ShipRow
import com.dreamcomfort.admin.ui.ChipRow
import com.dreamcomfort.admin.ui.DCCard
import com.dreamcomfort.admin.ui.ErrorBox
import com.dreamcomfort.admin.ui.Loading
import com.dreamcomfort.admin.ui.Nav
import com.dreamcomfort.admin.ui.Pill
import com.dreamcomfort.admin.ui.PrimaryButton
import com.dreamcomfort.admin.ui.Segmented
import com.dreamcomfort.admin.ui.TopBar
import com.dreamcomfort.admin.ui.bn
import com.dreamcomfort.admin.ui.parseIso
import com.dreamcomfort.admin.ui.rememberLoaded
import com.dreamcomfort.admin.ui.timeBd
import com.dreamcomfort.admin.ui.theme.C
import com.dreamcomfort.admin.ui.theme.tone

/** Why a confirmed order has not left yet (same groups as the web Shipping page). */
private fun holdOf(o: ShipRow): Pair<String, String> {
    val cs = o.courierStatus ?: ""
    return when {
        cs.contains("cancel") || cs.contains("reject") -> "কুরিয়ার ক্যান্সেল করেছে" to "red"
        o.courier.isBlank() || o.tracking.isBlank() -> "কুরিয়ারে পাঠানো হয়নি" to "red"
        cs == "in_transit" -> "কুরিয়ারে চলছে" to "cyan"
        !o.labelPrinted -> "লেবেল প্রিন্ট হয়নি" to "amber"
        else -> "হ্যান্ডওভারের অপেক্ষায় · ${o.courier}" to "blue"
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ShippingScreen(go: Nav) {
    var tab by rememberSaveable { mutableStateOf("shipped") }
    var day by rememberSaveable { mutableStateOf<String?>(null) }
    var hold by rememberSaveable { mutableStateOf("all") }
    val st = rememberLoaded(day, autoSeconds = 120) { Api.shipping(day) }
    val d = st.data

    Column(Modifier.fillMaxSize()) {
        TopBar("Shipping", sub = d?.date?.let { if (it == d.today) "আজ" else it }, below = {
            Segmented(listOf("shipped" to "Shipped · ${d?.shipped?.size ?: 0}", "pending" to "Not shipped · ${d?.pending?.size ?: 0}"), tab, { tab = it }, Modifier.padding(horizontal = 16.dp))
        })
        when {
            d == null && st.loading -> Loading()
            d == null -> ErrorBox(st.error ?: "লোড হয়নি", onRetry = { st.reload() })
            else -> PullToRefreshBox(isRefreshing = st.refreshing, onRefresh = { st.reload() }, modifier = Modifier.weight(1f)) {
                LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    if (tab == "shipped") {
                        item {
                            DCCard {
                                Text("শেষ ৭ দিন · দিন বাছুন", color = C.muted, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
                                val max = (d.days.maxOfOrNull { it.n } ?: 0).coerceAtLeast(1)
                                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                    d.days.forEach { x ->
                                        val on = x.d == d.date
                                        Column(Modifier.weight(1f).clip(RoundedCornerShape(8.dp)).background(if (on) C.primarySoft else Color.Transparent).clickable { day = x.d }.padding(vertical = 4.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                                            Text("${x.n}", fontSize = 11.sp, fontWeight = FontWeight.Bold, color = C.text2)
                                            Box(Modifier.height(52.dp).fillMaxWidth().padding(horizontal = 6.dp), contentAlignment = Alignment.BottomCenter) {
                                                Box(Modifier.fillMaxWidth().fillMaxHeight((x.n.toFloat() / max).coerceAtLeast(0.06f)).clip(RoundedCornerShape(5.dp)).background(if (on) C.primary else if (x.n > 0) Color(0xFFC7D7FE) else C.border))
                                            }
                                            Text(if (x.d == d.today) "আজ" else x.d.takeLast(2), fontSize = 10.5.sp, color = if (on) C.primary else C.muted, fontWeight = if (on) FontWeight.ExtraBold else FontWeight.SemiBold)
                                        }
                                    }
                                }
                            }
                        }
                        item {
                            val pieces = d.shipped.sumOf { it.pieces }
                            val byCourier = d.shipped.groupingBy { it.courier.ifBlank { "—" } }.eachCount()
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                Stat("${d.shipped.size}", "Orders", Modifier.weight(1f))
                                Stat("$pieces", "Pieces", Modifier.weight(1f))
                                Stat(byCourier.values.joinToString(" / "), byCourier.keys.joinToString(" / ") { it.replaceFirstChar { c -> c.uppercase() } }, Modifier.weight(1f))
                            }
                        }
                        if (d.shipped.isEmpty()) item { Text("এই দিনে কোনো অর্ডার শিপ হয়নি।", color = C.muted, modifier = Modifier.padding(20.dp)) }
                        items(d.shipped, key = { it.id }) { o ->
                            DCCard(onClick = { go.order(o.id) }, padding = 12.dp) {
                                Row(verticalAlignment = Alignment.CenterVertically) {
                                    Column(Modifier.weight(1f)) {
                                        Text("${o.no} · ${o.name}", fontWeight = FontWeight.Bold, fontSize = 14.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                        Text("${o.courier.replaceFirstChar { it.uppercase() }} · " + o.items.joinToString(", ") { "${it.name} ×${it.qty}" }, color = C.muted, fontSize = 12.5.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                    }
                                    Column(horizontalAlignment = Alignment.End, verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                        Text(timeBd(o.at), fontSize = 12.sp, fontWeight = FontWeight.Bold, color = C.text2)
                                        when (o.how) {
                                            "scan" -> Pill("Scan", tone("blue"))
                                            "courier" -> Pill("Courier pickup", tone("green"))
                                            else -> Pill("By hand", tone("violet"))
                                        }
                                    }
                                }
                            }
                        }
                    } else {
                        val groups = d.pending.groupBy { holdOf(it).first }
                        item {
                            ChipRow(listOf("all" to "All · ${d.pending.size}") + groups.map { (k, v) -> k to "$k · ${v.size}" }, hold, { hold = it }, Modifier.padding(horizontal = 0.dp))
                        }
                        val rows = if (hold == "all") d.pending else d.pending.filter { holdOf(it).first == hold }
                        if (rows.isEmpty()) item { Text("সব কনফার্মড অর্ডার শিপ হয়ে গেছে ✓", color = C.muted, modifier = Modifier.padding(20.dp)) }
                        items(rows, key = { it.id }) { o ->
                            val (label, t) = holdOf(o)
                            val hours = parseIso(o.at)?.let { (System.currentTimeMillis() - it.toEpochMilli()) / 3_600_000 } ?: 0
                            DCCard(onClick = { go.order(o.id) }, padding = 12.dp) {
                                Row(verticalAlignment = Alignment.CenterVertically) {
                                    Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                        Text("${o.no} · ${o.name}", fontWeight = FontWeight.Bold, fontSize = 14.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                        Pill(label, tone(t))
                                    }
                                    Pill(if (hours >= 48) "${bn(hours / 24)} দিন" else "${bn(hours)} ঘ.", tone(if (hours >= 24) "red" else if (hours >= 12) "amber" else "gray"))
                                }
                            }
                        }
                    }
                }
            }
        }
        Row(Modifier.fillMaxWidth().background(Color.White).padding(horizontal = 12.dp, vertical = 8.dp)) {
            PrimaryButton("হ্যান্ডওভারে পার্সেল স্ক্যান করুন", onClick = { go.web("/admin/dispatch", "কুরিয়ার হ্যান্ডওভার") }, icon = Icons.Outlined.QrCodeScanner, color = C.text, modifier = Modifier.fillMaxWidth(), height = 48.dp)
        }
    }
}

@Composable
private fun Stat(value: String, label: String, modifier: Modifier) {
    DCCard(modifier = modifier, padding = 12.dp) {
        Column {
            Text(value, fontSize = 19.sp, fontWeight = FontWeight.ExtraBold, maxLines = 1)
            Text(label, color = C.muted, fontSize = 12.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
    }
}
