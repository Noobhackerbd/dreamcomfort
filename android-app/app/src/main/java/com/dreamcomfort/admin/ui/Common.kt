package com.dreamcomfort.admin.ui

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.widget.Toast
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.outlined.CloudOff
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.dreamcomfort.admin.ui.theme.C
import com.dreamcomfort.admin.ui.theme.Tone
import java.text.NumberFormat
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale

// ---------------------------------------------------------------- formatting

private val bnDigits = charArrayOf('০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯')
fun bn(n: Number): String = n.toString().map { if (it in '0'..'9') bnDigits[it - '0'] else it }.joinToString("")
fun taka(v: Number): String = "৳" + NumberFormat.getIntegerInstance(Locale.US).format(Math.round(v.toDouble()))

private val DHAKA: ZoneId = ZoneId.of("Asia/Dhaka")
fun parseIso(s: String?): Instant? = try { if (s.isNullOrBlank()) null else Instant.parse(s) } catch (e: Exception) {
    try { java.time.OffsetDateTime.parse(s).toInstant() } catch (e2: Exception) { null }
}

fun ago(iso: String?): String {
    val t = parseIso(iso) ?: return ""
    val m = (System.currentTimeMillis() - t.toEpochMilli()) / 60000
    return when {
        m < 1 -> "এইমাত্র"
        m < 60 -> "${bn(m)} মি."
        m < 1440 -> "${bn(m / 60)} ঘ."
        m < 10080 -> "${bn(m / 1440)} দিন"
        else -> DateTimeFormatter.ofPattern("d MMM").withZone(DHAKA).format(t)
    }
}

fun timeBd(iso: String?): String {
    val t = parseIso(iso) ?: return ""
    return DateTimeFormatter.ofPattern("h:mm a", Locale.US).withZone(DHAKA).format(t)
}

fun dateTimeBd(iso: String?): String {
    val t = parseIso(iso) ?: return ""
    return DateTimeFormatter.ofPattern("d MMM, h:mm a", Locale.US).withZone(DHAKA).format(t)
}

/** 01XXXXXXXXX from any stored form (8801…, +8801…, 01…). */
fun localPhone(p: String): String {
    val d = p.filter { it.isDigit() }
    return when {
        d.startsWith("880") -> "0" + d.drop(3)
        d.startsWith("88") && d.length > 11 -> d.drop(2)
        d.length == 10 && d.startsWith("1") -> "0$d"
        else -> d
    }
}

fun dial(ctx: Context, phone: String) {
    try { ctx.startActivity(Intent(Intent.ACTION_DIAL, Uri.parse("tel:${localPhone(phone)}")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) } catch (_: Exception) { toast(ctx, "ডায়ালার খোলা যায়নি") }
}

fun whatsapp(ctx: Context, phone: String) {
    val n = "88" + localPhone(phone)
    try { ctx.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("https://wa.me/$n")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) } catch (_: Exception) { toast(ctx, "WhatsApp খোলা যায়নি") }
}

fun toast(ctx: Context, msg: String) = Toast.makeText(ctx, msg, Toast.LENGTH_SHORT).show()

// ---------------------------------------------------------------- building blocks

@Composable
fun DCCard(modifier: Modifier = Modifier, padding: Dp = 14.dp, onClick: (() -> Unit)? = null, content: @Composable ColumnScope.() -> Unit) {
    Column(
        modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(16.dp))
            .background(C.card)
            .border(1.dp, C.border, RoundedCornerShape(16.dp))
            .then(if (onClick != null) Modifier.clickable(onClick = onClick) else Modifier)
            .padding(padding),
        verticalArrangement = Arrangement.spacedBy(10.dp),
        content = content,
    )
}

@Composable
fun Pill(text: String, t: Tone, modifier: Modifier = Modifier, icon: ImageVector? = null) {
    Row(
        modifier.clip(RoundedCornerShape(99.dp)).background(t.bg).padding(horizontal = 8.dp, vertical = 3.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(3.dp),
    ) {
        if (icon != null) Icon(icon, null, tint = t.fg, modifier = Modifier.size(12.dp))
        Text(text, color = t.fg, fontSize = 11.5.sp, fontWeight = FontWeight.Bold, maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}

@Composable
fun IconBadge(icon: ImageVector, t: Tone, size: Dp = 36.dp) {
    Box(Modifier.size(size).clip(RoundedCornerShape(size * 0.3f)).background(t.bg), contentAlignment = Alignment.Center) {
        Icon(icon, null, tint = t.fg, modifier = Modifier.size(size * 0.5f))
    }
}

@Composable
fun Avatar(text: String, t: Tone, size: Dp = 40.dp) {
    Box(Modifier.size(size).clip(CircleShape).background(t.bg), contentAlignment = Alignment.Center) {
        Text(text.take(2), color = t.fg, fontWeight = FontWeight.ExtraBold, fontSize = 15.sp)
    }
}

@Composable
fun ChipRow(items: List<Pair<String, String>>, selected: String, onPick: (String) -> Unit, modifier: Modifier = Modifier) {
    Row(
        modifier.horizontalScroll(rememberScrollState()).padding(horizontal = 16.dp),
        horizontalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        items.forEach { (key, label) ->
            val on = key == selected
            Box(
                Modifier
                    .heightIn(min = 34.dp)
                    .clip(RoundedCornerShape(99.dp))
                    .background(if (on) C.text else Color.White)
                    .border(1.dp, if (on) C.text else C.input, RoundedCornerShape(99.dp))
                    .clickable { onPick(key) }
                    .padding(horizontal = 13.dp, vertical = 7.dp),
                contentAlignment = Alignment.Center,
            ) {
                Text(label, color = if (on) Color.White else C.text2, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, maxLines = 1)
            }
        }
    }
}

@Composable
fun Segmented(items: List<Pair<String, String>>, selected: String, onPick: (String) -> Unit, modifier: Modifier = Modifier) {
    Row(
        modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(Color(0xFFEEF0F3)).padding(4.dp),
        horizontalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        items.forEach { (key, label) ->
            val on = key == selected
            Box(
                Modifier
                    .weight(1f)
                    .height(36.dp)
                    .clip(RoundedCornerShape(9.dp))
                    .background(if (on) Color.White else Color.Transparent)
                    .clickable { onPick(key) },
                contentAlignment = Alignment.Center,
            ) {
                Text(label, fontSize = 13.5.sp, fontWeight = if (on) FontWeight.Bold else FontWeight.SemiBold, color = if (on) C.text else C.muted, maxLines = 1)
            }
        }
    }
}

@Composable
fun TopBar(title: String, sub: String? = null, onBack: (() -> Unit)? = null, actions: @Composable RowScope.() -> Unit = {}, below: (@Composable ColumnScope.() -> Unit)? = null) {
    Column(Modifier.fillMaxWidth().background(Color.White)) {
        Row(
            Modifier.fillMaxWidth().padding(start = if (onBack != null) 4.dp else 16.dp, end = 8.dp, top = 10.dp, bottom = if (below != null) 6.dp else 10.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            if (onBack != null) IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Filled.ArrowBack, "পেছনে", tint = C.text2) }
            Column(Modifier.weight(1f)) {
                Text(title, style = if (onBack != null) androidx.compose.material3.MaterialTheme.typography.titleLarge else androidx.compose.material3.MaterialTheme.typography.headlineMedium, maxLines = 1, overflow = TextOverflow.Ellipsis)
                if (sub != null) Text(sub, style = androidx.compose.material3.MaterialTheme.typography.bodySmall, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
            actions()
        }
        if (below != null) Column(Modifier.padding(bottom = 10.dp), verticalArrangement = Arrangement.spacedBy(10.dp), content = below)
        Box(Modifier.fillMaxWidth().height(1.dp).background(C.border))
    }
}

@Composable
fun Loading(modifier: Modifier = Modifier) {
    Box(modifier.fillMaxSize(), contentAlignment = Alignment.Center) { CircularProgressIndicator(color = C.primary, strokeWidth = 3.dp) }
}

@Composable
fun ErrorBox(message: String, onRetry: () -> Unit, modifier: Modifier = Modifier) {
    Column(modifier.fillMaxSize().padding(32.dp), verticalArrangement = Arrangement.Center, horizontalAlignment = Alignment.CenterHorizontally) {
        Icon(Icons.Outlined.CloudOff, null, tint = C.faint, modifier = Modifier.size(42.dp))
        Spacer(Modifier.height(10.dp))
        Text(message, color = C.text2, fontSize = 14.sp)
        Spacer(Modifier.height(14.dp))
        OutlinedButton(onClick = onRetry, shape = RoundedCornerShape(11.dp)) { Text("আবার চেষ্টা করুন") }
    }
}

@Composable
fun PrimaryButton(text: String, onClick: () -> Unit, modifier: Modifier = Modifier, enabled: Boolean = true, busy: Boolean = false, color: Color = C.primary, contentColor: Color = Color.White, icon: ImageVector? = null, height: Dp = 46.dp) {
    Button(
        onClick = onClick, enabled = enabled && !busy, modifier = modifier.height(height),
        shape = RoundedCornerShape(12.dp),
        colors = ButtonDefaults.buttonColors(containerColor = color, contentColor = contentColor, disabledContainerColor = color.copy(alpha = .5f), disabledContentColor = contentColor.copy(alpha = .8f)),
        contentPadding = PaddingValues(horizontal = 14.dp),
    ) {
        if (busy) CircularProgressIndicator(Modifier.size(18.dp), color = contentColor, strokeWidth = 2.dp)
        else {
            if (icon != null) { Icon(icon, null, Modifier.size(18.dp)); Spacer(Modifier.width(6.dp)) }
            Text(text, fontWeight = FontWeight.Bold, fontSize = 14.sp, maxLines = 1)
        }
    }
}

@Composable
fun GhostButton(text: String, onClick: () -> Unit, modifier: Modifier = Modifier, color: Color = C.text2, icon: ImageVector? = null, height: Dp = 46.dp, enabled: Boolean = true) {
    OutlinedButton(
        onClick = onClick, modifier = modifier.height(height), enabled = enabled, shape = RoundedCornerShape(12.dp),
        border = androidx.compose.foundation.BorderStroke(1.dp, C.input),
        colors = ButtonDefaults.outlinedButtonColors(contentColor = color),
        contentPadding = PaddingValues(horizontal = 12.dp),
    ) {
        if (icon != null) { Icon(icon, null, Modifier.size(17.dp)); Spacer(Modifier.width(5.dp)) }
        Text(text, fontWeight = FontWeight.Bold, fontSize = 13.5.sp, maxLines = 1)
    }
}

@Composable
fun SectionLabel(text: String, modifier: Modifier = Modifier) {
    Text(text, modifier.padding(start = 4.dp, top = 6.dp), color = C.muted, fontSize = 12.sp, fontWeight = FontWeight.Bold, letterSpacing = 0.6.sp)
}

@Composable
fun Divider() { Box(Modifier.fillMaxWidth().height(1.dp).background(C.line)) }
