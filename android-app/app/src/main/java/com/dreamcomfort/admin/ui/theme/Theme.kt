package com.dreamcomfort.admin.ui.theme

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Typography
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.sp

// Same palette as the white web admin: one blue accent, quiet greys.
object C {
    val primary = Color(0xFF2563EB)
    val primaryDark = Color(0xFF1D4ED8)
    val primarySoft = Color(0xFFEEF4FF)
    val bg = Color(0xFFF7F8FA)
    val card = Color.White
    val border = Color(0xFFEAECF0)
    val line = Color(0xFFF2F4F7)
    val text = Color(0xFF101828)
    val text2 = Color(0xFF344054)
    val muted = Color(0xFF667085)
    val faint = Color(0xFF98A2B3)
    val input = Color(0xFFD0D5DD)
    val green = Color(0xFF067647); val greenSoft = Color(0xFFECFDF3)
    val amber = Color(0xFFB54708); val amberSoft = Color(0xFFFFFAEB)
    val red = Color(0xFFB42318); val redSoft = Color(0xFFFEF3F2)
    val violet = Color(0xFF6941C6); val violetSoft = Color(0xFFF4F3FF)
    val cyan = Color(0xFF0E7490); val cyanSoft = Color(0xFFECFEFF)
    val orange = Color(0xFFC4320A); val orangeSoft = Color(0xFFFFF6ED)
    val gray = Color(0xFF475467); val graySoft = Color(0xFFF2F4F7)
    val wa = Color(0xFF16A34A)
}

data class Tone(val fg: Color, val bg: Color)

fun tone(name: String): Tone = when (name) {
    "blue" -> Tone(C.primaryDark, C.primarySoft)
    "green" -> Tone(C.green, C.greenSoft)
    "amber" -> Tone(C.amber, C.amberSoft)
    "red" -> Tone(C.red, C.redSoft)
    "violet" -> Tone(C.violet, C.violetSoft)
    "cyan" -> Tone(C.cyan, C.cyanSoft)
    "orange" -> Tone(C.orange, C.orangeSoft)
    else -> Tone(C.gray, C.graySoft)
}

fun statusTone(s: String): Tone = when (s) {
    "pending" -> tone("amber")
    "confirmed", "processing" -> tone("blue")
    "shipped" -> tone("cyan")
    "delivered" -> tone("green")
    "cancelled" -> tone("red")
    "returned" -> tone("orange")
    else -> tone("gray")
}

fun statusLabel(s: String): String = when (s) {
    "pending" -> "Pending"; "confirmed" -> "Confirmed"; "processing" -> "Processing"; "shipped" -> "Shipped"
    "delivered" -> "Delivered"; "cancelled" -> "Cancelled"; "returned" -> "Returned"
    else -> s.replaceFirstChar { it.uppercase() }
}

private val type = Typography(
    headlineMedium = TextStyle(fontSize = 24.sp, fontWeight = FontWeight.ExtraBold, letterSpacing = (-0.5).sp, color = C.text),
    titleLarge = TextStyle(fontSize = 20.sp, fontWeight = FontWeight.ExtraBold, color = C.text),
    titleMedium = TextStyle(fontSize = 16.sp, fontWeight = FontWeight.Bold, color = C.text),
    titleSmall = TextStyle(fontSize = 14.5.sp, fontWeight = FontWeight.Bold, color = C.text),
    bodyLarge = TextStyle(fontSize = 15.sp, color = C.text),
    bodyMedium = TextStyle(fontSize = 14.sp, color = C.text),
    bodySmall = TextStyle(fontSize = 12.5.sp, color = C.muted),
    labelLarge = TextStyle(fontSize = 14.sp, fontWeight = FontWeight.Bold),
    labelMedium = TextStyle(fontSize = 12.sp, fontWeight = FontWeight.SemiBold),
    labelSmall = TextStyle(fontSize = 11.sp, fontWeight = FontWeight.Bold),
)

@Composable
fun DCTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = lightColorScheme(
            primary = C.primary, onPrimary = Color.White, primaryContainer = C.primarySoft, onPrimaryContainer = C.primaryDark,
            background = C.bg, onBackground = C.text, surface = Color.White, onSurface = C.text,
            surfaceVariant = C.line, onSurfaceVariant = C.muted, outline = C.input, outlineVariant = C.border,
            error = C.red, secondaryContainer = C.primarySoft, onSecondaryContainer = C.primaryDark,
            surfaceContainer = Color.White, surfaceContainerLow = Color.White, surfaceContainerHigh = Color.White,
        ),
        typography = type,
        content = content,
    )
}
