package com.dreamcomfort.admin.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Add
import androidx.compose.material.icons.outlined.Call
import androidx.compose.material.icons.outlined.Chat
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material.icons.outlined.Place
import androidx.compose.material.icons.outlined.Refresh
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExtendedFloatingActionButton
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.dreamcomfort.admin.data.Api
import com.dreamcomfort.admin.data.OrderCard
import com.dreamcomfort.admin.data.OrderCounts
import com.dreamcomfort.admin.ui.ChipRow
import com.dreamcomfort.admin.ui.DCCard
import com.dreamcomfort.admin.ui.ErrorBox
import com.dreamcomfort.admin.ui.Loading
import com.dreamcomfort.admin.ui.Nav
import com.dreamcomfort.admin.ui.Pill
import com.dreamcomfort.admin.ui.ago
import com.dreamcomfort.admin.ui.bn
import com.dreamcomfort.admin.ui.dial
import com.dreamcomfort.admin.ui.taka
import com.dreamcomfort.admin.ui.theme.C
import com.dreamcomfort.admin.ui.theme.Tone
import com.dreamcomfort.admin.ui.theme.statusLabel
import com.dreamcomfort.admin.ui.theme.statusTone
import com.dreamcomfort.admin.ui.theme.tone
import com.dreamcomfort.admin.ui.toast
import com.dreamcomfort.admin.ui.whatsapp
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.filter
import kotlinx.coroutines.launch
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun OrdersScreen(go: Nav, status: String, onStatus: (String) -> Unit) {
    var query by rememberSaveable { mutableStateOf("") }
    var q by rememberSaveable { mutableStateOf("") }
    val list = remember { mutableStateListOf<OrderCard>() }
    var counts by remember { mutableStateOf(OrderCounts()) }
    var total by remember { mutableIntStateOf(0) }
    var page by remember { mutableIntStateOf(1) }
    var hasMore by remember { mutableStateOf(false) }
    var loading by remember { mutableStateOf(true) }
    var refreshing by remember { mutableStateOf(false) }
    var loadingMore by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var tick by remember { mutableIntStateOf(0) }
    val scope = rememberCoroutineScope()
    val listState = rememberLazyListState()

    // Debounced search.
    LaunchedEffect(query) { delay(400); q = query.trim() }

    LaunchedEffect(status, q, tick) {
        if (list.isEmpty()) loading = true else refreshing = true
        try {
            val r = Api.orders(status, q, 1)
            list.clear(); list.addAll(r.orders)
            counts = r.counts; total = r.total; page = 1; hasMore = r.hasMore; error = null
            if (tick == 0) listState.scrollToItem(0)
        } catch (e: Exception) { error = e.message }
        loading = false; refreshing = false
    }
    // Next page near the end.
    LaunchedEffect(listState, status, q) {
        snapshotFlow { listState.layoutInfo.visibleItemsInfo.lastOrNull()?.index ?: 0 }
            .distinctUntilChanged()
            .filter { it >= list.size - 5 }
            .collect {
                if (!hasMore || loadingMore) return@collect
                loadingMore = true
                try {
                    val r = Api.orders(status, q, page + 1)
                    val have = list.map { it.id }.toHashSet()
                    list.addAll(r.orders.filter { it.id !in have }); page += 1; hasMore = r.hasMore
                } catch (_: Exception) { }
                loadingMore = false
            }
    }

    fun replace(o: OrderCard) { val i = list.indexOfFirst { it.id == o.id }; if (i >= 0) list[i] = o }

    val chips = listOf(
        "" to "All · ${counts.all}", "pending" to "Pending · ${counts.pending}", "call_attempt" to "কল অ্যাটেম্পট · ${counts.call_attempt}",
        "booked" to "Booked", "confirmed" to "Confirmed · ${counts.confirmed}", "shipped" to "Shipped · ${counts.shipped}",
        "delivered" to "Delivered", "cancelled" to "Cancelled", "returned" to "Returned",
    )

    Box(Modifier.fillMaxSize()) {
        Column(Modifier.fillMaxSize()) {
            Column(Modifier.fillMaxWidth().background(Color.White).padding(top = 12.dp, bottom = 10.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text("Orders", fontSize = 24.sp, fontWeight = FontWeight.ExtraBold, modifier = Modifier.padding(horizontal = 16.dp))
                Row(
                    Modifier.padding(horizontal = 16.dp).fillMaxWidth().height(44.dp).clip(RoundedCornerShape(12.dp)).background(Color(0xFFF9FAFB))
                        .border(1.dp, C.input, RoundedCornerShape(12.dp)).padding(horizontal = 12.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Icon(Icons.Outlined.Search, null, tint = C.muted, modifier = Modifier.size(19.dp))
                    Spacer(Modifier.width(8.dp))
                    Box(Modifier.weight(1f)) {
                        if (query.isEmpty()) Text("অর্ডার নং, নাম, ফোন বা IP", color = C.faint, fontSize = 14.sp)
                        BasicTextField(query, { query = it }, singleLine = true, textStyle = TextStyle(fontSize = 14.sp, color = C.text),
                            keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search), modifier = Modifier.fillMaxWidth())
                    }
                    if (query.isNotEmpty()) Icon(Icons.Outlined.Close, "মুছুন", tint = C.muted, modifier = Modifier.size(18.dp).clickable { query = "" })
                }
                ChipRow(chips, status, onStatus)
            }
            Box(Modifier.fillMaxWidth().height(1.dp).background(C.border))

            when {
                loading && list.isEmpty() -> Loading()
                error != null && list.isEmpty() -> ErrorBox(error!!, onRetry = { tick++ })
                else -> PullToRefreshBox(isRefreshing = refreshing, onRefresh = { tick++ }, modifier = Modifier.fillMaxSize()) {
                    LazyColumn(state = listState, modifier = Modifier.fillMaxSize(), contentPadding = PaddingValues(start = 12.dp, end = 12.dp, top = 10.dp, bottom = 96.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        item { Text("${bn(total)}টা অর্ডার", color = C.muted, fontSize = 12.5.sp, modifier = Modifier.padding(start = 4.dp)) }
                        if (list.isEmpty()) item { Text("কোনো অর্ডার নেই।", color = C.muted, modifier = Modifier.padding(24.dp)) }
                        items(list, key = { it.id }) { o -> OrderCardView(o, go = go, onChange = ::replace) }
                        if (loadingMore) item { Box(Modifier.fillMaxWidth().padding(12.dp), contentAlignment = Alignment.Center) { CircularProgressIndicator(Modifier.size(22.dp), strokeWidth = 2.dp) } }
                    }
                }
            }
        }
        ExtendedFloatingActionButton(
            onClick = { go.web("/admin/orders?new=1", "নতুন অর্ডার") },
            icon = { Icon(Icons.Outlined.Add, null) }, text = { Text("New order", fontWeight = FontWeight.Bold) },
            containerColor = C.primary, contentColor = Color.White, shape = RoundedCornerShape(16.dp),
            modifier = Modifier.align(Alignment.BottomEnd).padding(16.dp),
        )
    }
}

fun addrTone(level: String): Pair<String, Tone> = when (level) {
    "ok" -> "ঠিকানা ✓" to tone("green")
    "weak" -> "ঠিকানা দুর্বল" to tone("amber")
    else -> "ঠিকানা অসম্পূর্ণ" to tone("red")
}

fun courierRejected(s: String?): Boolean = s != null && (s.contains("cancel") || s.contains("reject"))

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun OrderCardView(o: OrderCard, go: Nav, onChange: (OrderCard) -> Unit) {
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    var busy by remember { mutableStateOf<String?>(null) }
    var askResend by remember { mutableStateOf(false) }

    fun act(name: String, after: (com.dreamcomfort.admin.data.ActionResponse) -> Unit) {
        if (busy != null) return
        busy = name
        scope.launch {
            try {
                val r = Api.action(o.id, buildJsonObject { put("action", name) })
                if (r.ok) after(r) else toast(ctx, r.error ?: "হয়নি")
            } catch (e: Exception) { toast(ctx, e.message ?: "হয়নি") }
            busy = null
        }
    }

    DCCard(onClick = { go.order(o.id) }, padding = 12.dp) {
        Row(verticalAlignment = Alignment.Top) {
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(o.no, fontWeight = FontWeight.ExtraBold, fontSize = 14.5.sp)
                    Pill(statusLabel(o.status), statusTone(o.status))
                }
                Text(o.name.ifBlank { "নাম নেই" }, fontSize = 14.sp, fontWeight = FontWeight.SemiBold)
                Text(
                    o.items.joinToString(", ") { "${it.name} ×${it.qty}" } + (if (o.district.isNotBlank()) " · ${o.district}" else ""),
                    color = C.muted, fontSize = 12.5.sp, maxLines = 1, overflow = TextOverflow.Ellipsis,
                )
            }
            Column(horizontalAlignment = Alignment.End) {
                Text(taka(o.total), fontWeight = FontWeight.ExtraBold, fontSize = 15.sp)
                Text(ago(o.createdAt), color = C.muted, fontSize = 11.5.sp)
            }
        }
        val tags = o.addr != null || (o.calls > 0 && o.status == "pending") || o.booked || o.risk != null || o.ipCity != null || o.courierNote.isNotBlank()
        if (tags) FlowRow(horizontalArrangement = Arrangement.spacedBy(4.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            o.addr?.let { val (l, t) = addrTone(it.level); Pill(l, t, icon = Icons.Outlined.Place) }
            if (o.calls > 0 && o.status == "pending") Pill("📞 ${bn(o.calls)} বার কল · ধরেনি", tone(if (o.calls >= 3) "red" else "amber"))
            if (o.booked) Pill("Booked" + (o.bookedDate?.let { " · $it" } ?: ""), tone("violet"))
            o.risk?.let { Pill((if (it.level == "risk") "⚠ " else "↻ ") + it.text, tone(if (it.level == "risk") "red" else "amber")) }
            o.ipCity?.let { Pill("IP · $it", tone("gray")) }
            if (o.courierNote.isNotBlank()) Pill("🚚 ${o.courierNote}", tone("blue"))
        }
        Box(Modifier.fillMaxWidth().height(1.dp).background(C.line))
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            // Call: counts the attempt (like the web) and opens the dialer.
            Row(
                Modifier.heightIn(min = 38.dp).clip(RoundedCornerShape(10.dp)).background(C.graySoft)
                    .clickable {
                        dial(ctx, o.phone)
                        if (o.status == "pending") act("call") { r -> onChange(o.copy(calls = r.count ?: (o.calls + 1))) }
                        else scope.launch { try { Api.action(o.id, buildJsonObject { put("action", "call_click") }) } catch (_: Exception) { } }
                    }
                    .padding(horizontal = 10.dp, vertical = 8.dp),
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(5.dp),
            ) {
                Icon(Icons.Outlined.Call, "কল", tint = C.text2, modifier = Modifier.size(17.dp))
                if (o.status == "pending") Box(
                    Modifier.clip(RoundedCornerShape(99.dp)).background(if (o.calls >= 3) Color(0xFFD92D20) else if (o.calls > 0) C.amber else Color(0xFFE4E7EC)).padding(horizontal = 6.dp, vertical = 1.dp),
                ) { Text("${o.calls}", color = if (o.calls > 0) Color.White else C.gray, fontSize = 11.sp, fontWeight = FontWeight.Bold) }
            }
            Box(
                Modifier.size(38.dp).clip(RoundedCornerShape(10.dp)).background(C.greenSoft).clickable { whatsapp(ctx, o.phone) },
                contentAlignment = Alignment.Center,
            ) { Icon(Icons.Outlined.Chat, "WhatsApp", tint = C.wa, modifier = Modifier.size(17.dp)) }
            val rejected = courierRejected(o.courierStatus) && o.status in listOf("confirmed", "processing")
            Text(
                when {
                    o.courier.isBlank() -> "Not sent"
                    else -> o.courier.replaceFirstChar { it.uppercase() } + (o.courierStatus?.let { " · " + it.replace('_', ' ') } ?: "")
                },
                color = if (rejected) C.red else C.muted, fontWeight = if (rejected) FontWeight.Bold else FontWeight.Normal,
                fontSize = 12.sp, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f),
            )
            if (rejected) Row(
                Modifier.heightIn(min = 38.dp).clip(RoundedCornerShape(10.dp)).background(C.redSoft).clickable { askResend = true }.padding(horizontal = 10.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                if (busy == "resend") CircularProgressIndicator(Modifier.size(15.dp), color = C.red, strokeWidth = 2.dp)
                else Icon(Icons.Outlined.Refresh, null, tint = C.red, modifier = Modifier.size(16.dp))
                Text(" আবার পাঠান", color = C.red, fontSize = 13.sp, fontWeight = FontWeight.Bold)
            }
            if (o.status == "pending") Box(
                Modifier.heightIn(min = 38.dp).clip(RoundedCornerShape(10.dp)).background(C.primary)
                    .clickable { act("confirm") { onChange(o.copy(status = "confirmed")); toast(ctx, "${o.no} কনফার্ম হয়েছে") } }
                    .padding(horizontal = 16.dp),
                contentAlignment = Alignment.Center,
            ) {
                if (busy == "confirm") CircularProgressIndicator(Modifier.size(16.dp), color = Color.White, strokeWidth = 2.dp)
                else Text("Confirm", color = Color.White, fontWeight = FontWeight.Bold, fontSize = 13.5.sp)
            }
        }
    }

    if (askResend) AlertDialog(
        onDismissRequest = { askResend = false },
        title = { Text("${o.no} আবার কুরিয়ারে পাঠাবেন?") },
        text = { Text("একই নাম, ফোন, ঠিকানা আর টাকায় একই কুরিয়ারে নতুন কনসাইনমেন্ট হবে। পুরনো পার্সেল কুরিয়ারে চালু থাকলে দুইটা হয়ে যেতে পারে।") },
        confirmButton = { TextButton(onClick = { askResend = false; act("resend") { onChange(o.copy(courierStatus = "pickup_requested")); toast(ctx, "আবার পাঠানো হয়েছে") } }) { Text("হ্যাঁ, পাঠান") } },
        dismissButton = { TextButton(onClick = { askResend = false }) { Text("বাতিল") } },
        containerColor = Color.White,
    )
}
