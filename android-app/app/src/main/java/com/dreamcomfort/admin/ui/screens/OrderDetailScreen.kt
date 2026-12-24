package com.dreamcomfort.admin.ui.screens

import androidx.compose.foundation.background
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
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Call
import androidx.compose.material.icons.outlined.Chat
import androidx.compose.material.icons.outlined.ContentCopy
import androidx.compose.material.icons.outlined.Inventory2
import androidx.compose.material.icons.outlined.MoreVert
import androidx.compose.material.icons.outlined.Place
import androidx.compose.material.icons.outlined.Refresh
import androidx.compose.material.icons.outlined.Warning
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.OutlinedTextField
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
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.dreamcomfort.admin.data.Api
import com.dreamcomfort.admin.data.OrderDetail
import com.dreamcomfort.admin.ui.Avatar
import com.dreamcomfort.admin.ui.DCCard
import com.dreamcomfort.admin.ui.Divider
import com.dreamcomfort.admin.ui.ErrorBox
import com.dreamcomfort.admin.ui.GhostButton
import com.dreamcomfort.admin.ui.Loading
import com.dreamcomfort.admin.ui.Nav
import com.dreamcomfort.admin.ui.Pill
import com.dreamcomfort.admin.ui.PrimaryButton
import com.dreamcomfort.admin.ui.TopBar
import com.dreamcomfort.admin.ui.ago
import com.dreamcomfort.admin.ui.bn
import com.dreamcomfort.admin.ui.dateTimeBd
import com.dreamcomfort.admin.ui.dial
import com.dreamcomfort.admin.ui.localPhone
import com.dreamcomfort.admin.ui.rememberLoaded
import com.dreamcomfort.admin.ui.taka
import com.dreamcomfort.admin.ui.theme.C
import com.dreamcomfort.admin.ui.theme.statusLabel
import com.dreamcomfort.admin.ui.theme.statusTone
import com.dreamcomfort.admin.ui.theme.tone
import com.dreamcomfort.admin.ui.timeBd
import com.dreamcomfort.admin.ui.toast
import com.dreamcomfort.admin.ui.whatsapp
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put

private val STEPS = listOf("pending" to "Pending", "confirmed" to "Confirmed", "shipped" to "Shipped", "delivered" to "Delivered")

@Composable
fun OrderDetailScreen(id: String, go: Nav) {
    val st = rememberLoaded(id) { Api.order(id).order ?: throw Exception("অর্ডার পাওয়া যায়নি।") }
    val o = st.data
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    var busy by remember { mutableStateOf<String?>(null) }
    var menu by remember { mutableStateOf(false) }
    var askCancel by remember { mutableStateOf(false) }
    var askResend by remember { mutableStateOf(false) }
    var reason by remember { mutableStateOf("") }

    fun run(body: JsonObject, ok: String? = null) {
        if (busy != null) return
        busy = body["action"]?.jsonPrimitive?.content
        scope.launch {
            try {
                val r = Api.action(id, body)
                if (r.ok) { ok?.let { toast(ctx, it) }; st.reload() }
                else if (r.needReason == true) { askCancel = true; toast(ctx, r.error ?: "কারণ লিখুন") }
                else toast(ctx, r.error ?: "হয়নি")
            } catch (e: Exception) { toast(ctx, e.message ?: "হয়নি") }
            busy = null
        }
    }
    fun act(name: String, ok: String? = null) = run(buildJsonObject { put("action", name) }, ok)
    fun setStatus(s: String, why: String? = null) = run(buildJsonObject { put("action", "status"); put("status", s); if (why != null) put("reason", why) }, "স্ট্যাটাস: ${statusLabel(s)}")

    Column(Modifier.fillMaxSize().imePadding()) {
        TopBar(
            title = o?.no ?: "অর্ডার", sub = o?.let { dateTimeBd(it.createdAt) + (it.source?.let { s -> " · $s" } ?: "") }, onBack = go.back,
            actions = {
                if (o != null) Pill(if (o.status == "cancelled") "Cancelled" else statusLabel(o.status), statusTone(o.status))
                Box {
                    IconButton(onClick = { menu = true }) { Icon(Icons.Outlined.MoreVert, "আরও", tint = C.text2) }
                    DropdownMenu(expanded = menu, onDismissRequest = { menu = false }, containerColor = Color.White) {
                        listOf("pending", "confirmed", "processing", "shipped", "delivered", "returned").forEach { s ->
                            DropdownMenuItem(text = { Text("স্ট্যাটাস → ${statusLabel(s)}") }, onClick = { menu = false; setStatus(s) })
                        }
                        DropdownMenuItem(text = { Text("Cancel করুন", color = C.red) }, onClick = { menu = false; askCancel = true })
                        DropdownMenuItem(text = { Text("ওয়েবে এডিট করুন") }, onClick = { menu = false; go.web("/admin/orders/$id", o?.no ?: "অর্ডার") })
                    }
                }
            },
        )
        when {
            o == null && st.loading -> Loading()
            o == null -> ErrorBox(st.error ?: "লোড হয়নি", onRetry = { st.reload() })
            else -> {
                LazyColumn(Modifier.weight(1f), contentPadding = PaddingValues(12.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    item { Stepper(o.status) }
                    item { CustomerCard(o, busy, onCall = {
                        dial(ctx, o.phone)
                        if (o.status == "pending") act("call") else scope.launch { try { Api.action(id, buildJsonObject { put("action", "call_click") }) } catch (_: Exception) { } }
                    }, onReset = { act("reset_calls", "কল কাউন্ট রিসেট হয়েছে") }) }
                    item { AddressCard(o, busy, onRecheck = { act("recheck_address", "AI আবার চেক করেছে") }, onApply = { act("apply_address", "AI-র ঠিকানা বসানো হয়েছে") }, onRevert = { act("revert_address", "আগের ঠিকানা ফেরত") }, onEdit = { go.web("/admin/orders/$id", o.no) }) }
                    o.risk?.let { r -> item {
                        DCCard {
                            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                Icon(Icons.Outlined.Warning, null, tint = if (r.level == "risk") C.red else C.amber, modifier = Modifier.size(18.dp))
                                Text(r.text, fontWeight = FontWeight.Bold, color = if (r.level == "risk") C.red else C.amber, fontSize = 14.sp)
                            }
                            r.list.forEach { Text("• $it", fontSize = 13.sp, color = C.text2) }
                            if (o.ip != null) Text("IP: ${o.ip}" + (o.ipPlace?.let { " · $it" } ?: ""), color = C.muted, fontSize = 12.sp)
                        }
                    } }
                    item { ItemsCard(o) }
                    item { CourierCard(o, busy, onResend = { askResend = true }, onNote = { t -> run(buildJsonObject { put("action", "courier_note"); put("text", t) }, "কুরিয়ার নোট সেভ হয়েছে") }) }
                    if (o.notes.isNotBlank()) item {
                        DCCard { Text("নোট (আমাদের জন্য)", color = C.muted, fontSize = 12.5.sp, fontWeight = FontWeight.Bold); Text(o.notes, fontSize = 14.sp) }
                    }
                    if (o.activity.isNotEmpty()) item { ActivityCard(o) }
                    item { Spacer(Modifier.height(8.dp)) }
                }
                // Next step for this order.
                val next: Pair<String, String>? = when (o.status) {
                    "pending" -> "confirmed" to (if (o.courier.isBlank()) "Confirm & send to courier" else "Confirm")
                    "confirmed", "processing" -> "shipped" to "Mark shipped"
                    "shipped" -> "delivered" to "Mark delivered"
                    else -> null
                }
                Row(Modifier.fillMaxWidth().background(Color.White).padding(12.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    if (o.status !in listOf("cancelled", "delivered", "returned")) GhostButton("Cancel", onClick = { askCancel = true }, color = C.red, height = 50.dp)
                    if (next != null) PrimaryButton(next.second, onClick = { if (next.first == "confirmed") act("confirm", "কনফার্ম হয়েছে") else setStatus(next.first) }, busy = busy == "confirm" || busy == "status", modifier = Modifier.weight(1f), height = 50.dp)
                    else Box(Modifier.weight(1f).height(50.dp).clip(RoundedCornerShape(12.dp)).background(statusTone(o.status).bg), contentAlignment = Alignment.Center) {
                        Text(statusLabel(o.status) + (o.cancelReason?.let { " · $it" } ?: ""), color = statusTone(o.status).fg, fontWeight = FontWeight.Bold)
                    }
                }
            }
        }
    }

    if (askCancel) AlertDialog(
        onDismissRequest = { askCancel = false },
        title = { Text("অর্ডার Cancel করবেন?") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("কেন cancel হচ্ছে লিখুন (Team-এ দেখা যায়)।", fontSize = 14.sp)
                OutlinedTextField(reason, { reason = it }, placeholder = { Text("যেমন: ফোন ধরেনি ৩ বার") }, modifier = Modifier.fillMaxWidth())
            }
        },
        confirmButton = { TextButton(onClick = { askCancel = false; setStatus("cancelled", reason.trim().ifBlank { null }) }) { Text("Cancel করুন", color = C.red) } },
        dismissButton = { TextButton(onClick = { askCancel = false }) { Text("থাক") } },
        containerColor = Color.White,
    )
    if (askResend) AlertDialog(
        onDismissRequest = { askResend = false },
        title = { Text("আবার কুরিয়ারে পাঠাবেন?") },
        text = { Text("একই নাম, ফোন, ঠিকানা আর টাকায় একই কুরিয়ারে নতুন কনসাইনমেন্ট হবে। পুরনো পার্সেল কুরিয়ারে চালু থাকলে দুইটা হয়ে যেতে পারে।") },
        confirmButton = { TextButton(onClick = { askResend = false; act("resend", "আবার পাঠানো হয়েছে") }) { Text("হ্যাঁ, পাঠান") } },
        dismissButton = { TextButton(onClick = { askResend = false }) { Text("বাতিল") } },
        containerColor = Color.White,
    )
}

@Composable
internal fun Stepper(status: String) {
    val idx = when (status) { "pending" -> 0; "confirmed", "processing" -> 1; "shipped" -> 2; "delivered" -> 3; else -> -1 }
    DCCard {
        Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
            STEPS.forEachIndexed { i, (_, label) ->
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Box(Modifier.fillMaxWidth().height(5.dp).clip(RoundedCornerShape(99.dp)).background(if (idx >= i) C.primary else C.border))
                    Text(label, fontSize = 11.5.sp, fontWeight = if (i == idx) FontWeight.ExtraBold else FontWeight.SemiBold, color = if (idx >= i) C.text else C.muted)
                }
            }
        }
        if (idx < 0) Text("এই অর্ডার ${statusLabel(status)}", color = statusTone(status).fg, fontWeight = FontWeight.Bold, fontSize = 13.sp)
    }
}

@Composable
internal fun CustomerCard(o: OrderDetail, busy: String?, onCall: () -> Unit, onReset: () -> Unit) {
    val ctx = LocalContext.current
    val clip = LocalClipboardManager.current
    DCCard {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Avatar(o.name.ifBlank { "?" }.take(2), tone("blue"), 44.dp)
            Column(Modifier.weight(1f).padding(start = 12.dp)) {
                Text(o.name.ifBlank { "নাম নেই" }, fontSize = 16.sp, fontWeight = FontWeight.Bold)
                Text(localPhone(o.phone), color = C.text2, fontSize = 14.sp, modifier = Modifier.clickable { clip.setText(AnnotatedString(localPhone(o.phone))); toast(ctx, "নম্বর কপি হয়েছে") })
            }
            o.ratio?.let { r -> if (r.total > 0) Pill("${r.ratio}% success · ${r.success}/${r.total}", tone(if (r.ratio >= 80) "green" else if (r.ratio >= 50) "amber" else "red")) }
        }
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            PrimaryButton("Call" + (if (o.status == "pending") " · ${o.calls}" else ""), onClick = onCall, icon = Icons.Outlined.Call, busy = busy == "call", modifier = Modifier.weight(1f))
            PrimaryButton("WhatsApp", onClick = { whatsapp(ctx, o.phone) }, icon = Icons.Outlined.Chat, color = C.greenSoft, contentColor = C.green, modifier = Modifier.weight(1f))
            GhostButton("", onClick = { clip.setText(AnnotatedString(localPhone(o.phone))); toast(ctx, "নম্বর কপি হয়েছে") }, icon = Icons.Outlined.ContentCopy)
        }
        if (o.calls > 0 && o.status == "pending") Row(
            Modifier.fillMaxWidth().clip(RoundedCornerShape(10.dp)).background(C.amberSoft).padding(horizontal = 10.dp, vertical = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text("${bn(o.calls)} বার কল করা হয়েছে · ধরেনি" + (o.lastCallAt?.let { " · শেষ কল ${timeBd(it)}" } ?: ""), color = C.amber, fontSize = 12.5.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
            Text("Reset", color = C.amber, fontSize = 12.5.sp, fontWeight = FontWeight.Bold, modifier = Modifier.clickable(onClick = onReset).padding(4.dp))
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun AddressCard(o: OrderDetail, busy: String?, onRecheck: () -> Unit, onApply: () -> Unit, onRevert: () -> Unit, onEdit: () -> Unit) {
    val text = listOf(o.addressLine, o.area, o.city.takeIf { it != o.district }, o.district).filter { !it.isNullOrBlank() }.joinToString(", ")
    DCCard {
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Icon(Icons.Outlined.Place, null, tint = C.muted, modifier = Modifier.size(18.dp).padding(top = 2.dp))
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text(text.ifBlank { "ঠিকানা নেই" }, fontSize = 14.5.sp, lineHeight = 21.sp)
                val a = o.address
                FlowRow(horizontalArrangement = Arrangement.spacedBy(4.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    if (a != null) { val (l, t) = addrTone(a.level); Pill(if (a.stale) "ঠিকানা বদলেছে · আবার চেক" else l, if (a.stale) tone("gray") else t) }
                    if (a?.autoApplied == true) Pill("AI সাজিয়েছে", tone("violet"))
                    if (o.ipPlace != null) Pill("IP · ${o.ipPlace}", tone("gray"))
                }
                a?.issues?.takeIf { it.isNotEmpty() }?.let { Text("⚠ " + it.joinToString(" · "), color = C.amber, fontSize = 12.5.sp, fontWeight = FontWeight.SemiBold) }
                if (a?.autoApplied == true && !a.before.isNullOrBlank()) Text("কাস্টমার লিখেছিল: ${a.before}", color = C.muted, fontSize = 12.sp)
                if (a != null && !a.autoApplied && !a.aligned.isNullOrBlank() && a.aligned != o.addressLine) Text("AI-র সাজানো: ${a.aligned}", color = C.muted, fontSize = 12.sp)
            }
        }
        FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            GhostButton(if (busy == "recheck_address") "চেক হচ্ছে…" else "AI দিয়ে আবার চেক", onClick = onRecheck, height = 36.dp, icon = Icons.Outlined.Refresh, enabled = busy == null)
            val a = o.address
            if (a?.autoApplied == true) GhostButton("আগের ঠিকানায় ফেরত", onClick = onRevert, height = 36.dp, enabled = busy == null)
            else if (a != null && !a.aligned.isNullOrBlank() && a.aligned != o.addressLine && !a.stale) GhostButton("AI-র ঠিকানা বসান", onClick = onApply, height = 36.dp, enabled = busy == null)
            GhostButton("Edit", onClick = onEdit, height = 36.dp, color = C.primary)
        }
    }
}

@Composable
internal fun ItemsCard(o: OrderDetail) {
    DCCard {
        Text("Items", color = C.muted, fontSize = 13.sp, fontWeight = FontWeight.Bold)
        o.items.forEach { it ->
            Row(verticalAlignment = Alignment.CenterVertically) {
                Box(Modifier.size(42.dp).clip(RoundedCornerShape(10.dp)).background(C.graySoft), contentAlignment = Alignment.Center) { Icon(Icons.Outlined.Inventory2, null, tint = C.muted, modifier = Modifier.size(20.dp)) }
                Column(Modifier.weight(1f).padding(start = 12.dp)) {
                    Text(it.name, fontSize = 14.sp, fontWeight = FontWeight.SemiBold)
                    Text("${taka(it.price)} × ${it.qty}", color = C.muted, fontSize = 12.5.sp)
                }
                Text(taka(it.price * it.qty), fontWeight = FontWeight.Bold)
            }
        }
        Divider()
        Row { Text("Delivery", color = C.muted, modifier = Modifier.weight(1f), fontSize = 13.5.sp); Text(taka(o.shipping), color = C.muted, fontSize = 13.5.sp) }
        if (o.discount > 0) Row { Text("Discount", color = C.muted, modifier = Modifier.weight(1f), fontSize = 13.5.sp); Text("−" + taka(o.discount), color = C.muted, fontSize = 13.5.sp) }
        Row { Text("Collect (COD)", fontWeight = FontWeight.ExtraBold, modifier = Modifier.weight(1f), fontSize = 15.sp); Text(taka(o.total), fontWeight = FontWeight.ExtraBold, fontSize = 15.sp) }
    }
}

@Composable
internal fun CourierCard(o: OrderDetail, busy: String?, onResend: () -> Unit, onNote: (String) -> Unit) {
    var editing by remember { mutableStateOf(false) }
    var note by remember(o.courierNote) { mutableStateOf(o.courierNote) }
    DCCard {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text("Courier", color = C.muted, fontSize = 13.sp, fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f))
            Pill(if (o.courier.isBlank()) "Not sent" else o.courier.replaceFirstChar { it.uppercase() }, if (o.courier.isBlank()) tone("gray") else tone("blue"))
        }
        if (o.tracking.isNotBlank()) Text(o.tracking + (o.courierStatus?.let { " · " + it.replace('_', ' ') } ?: ""), fontSize = 14.sp, color = if (courierRejected(o.courierStatus)) C.red else C.text2)
        else if (o.status == "pending") Text("কনফার্ম করলে Settings-এ চালু কুরিয়ারে চলে যাবে।", color = C.muted, fontSize = 13.sp)
        o.courierLast?.takeIf { it.isNotBlank() }?.let { Text("শেষ আপডেট: $it", color = C.muted, fontSize = 12.sp) }
        if (o.tracking.isNotBlank() || o.status in listOf("confirmed", "processing")) {
            GhostButton(if (busy == "resend") "পাঠানো হচ্ছে…" else "আবার কুরিয়ারে পাঠান", onClick = onResend, color = C.red, icon = Icons.Outlined.Refresh, height = 38.dp, enabled = busy == null)
        }
        if (editing) {
            OutlinedTextField(note, { note = it.take(300) }, label = { Text("কুরিয়ার নোট (রাইডারের জন্য)") }, modifier = Modifier.fillMaxWidth())
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                PrimaryButton("সেভ", onClick = { editing = false; onNote(note.trim()) }, height = 38.dp)
                GhostButton("বাতিল", onClick = { editing = false; note = o.courierNote }, height = 38.dp)
            }
        } else Row(
            Modifier.fillMaxWidth().clip(RoundedCornerShape(10.dp)).background(C.primarySoft).clickable { editing = true }.padding(10.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Text("Courier note", color = C.primaryDark, fontSize = 12.sp, fontWeight = FontWeight.Bold)
            Text(o.courierNote.ifBlank { "নেই — যোগ করতে চাপুন" }, color = C.primaryDark, fontSize = 13.sp, modifier = Modifier.weight(1f))
        }
    }
}

@Composable
internal fun ActivityCard(o: OrderDetail) {
    DCCard {
        Text("টাইমলাইন", color = C.muted, fontSize = 13.sp, fontWeight = FontWeight.Bold)
        o.activity.take(12).forEach { a ->
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                Box(Modifier.padding(top = 6.dp).size(7.dp).clip(RoundedCornerShape(99.dp)).background(C.primary))
                Column(Modifier.weight(1f)) {
                    Text(activityText(a.action, a.detail), fontSize = 13.5.sp)
                    Text("${a.by.ifBlank { "—" }} · ${ago(a.at)}", color = C.muted, fontSize = 11.5.sp)
                }
            }
        }
    }
}

private fun activityText(action: String, detail: kotlinx.serialization.json.JsonElement?): String {
    val d = detail as? JsonObject
    fun s(k: String) = d?.get(k)?.let { try { it.jsonPrimitive.content } catch (e: Exception) { null } }
    return when (action) {
        "status" -> "স্ট্যাটাস ${s("from") ?: ""} → ${s("to") ?: ""}" + (s("reason")?.let { " ($it)" } ?: "")
        "call" -> if (s("via") == "number") "কল করেছে" else "কল অ্যাটেম্পট #${s("count") ?: ""}"
        "call_reset" -> "কল কাউন্ট রিসেট"
        "edit_info" -> if (s("via") == "ai_align") "AI ঠিকানা সাজিয়েছে" else if (s("via") == "ai_revert") "আগের ঠিকানা ফেরত" else "তথ্য এডিট"
        "edit_items" -> "পণ্য এডিট"
        "booked" -> "Booked"
        "carrybee", "courier" -> "কুরিয়ারে পাঠানো" + (s("consignment")?.let { " · $it" } ?: "")
        "sms" -> "SMS"
        "created" -> "অর্ডার তৈরি"
        else -> action
    }
}
