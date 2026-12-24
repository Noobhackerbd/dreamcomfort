package com.dreamcomfort.admin.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.CheckCircle
import androidx.compose.material.icons.outlined.Lock
import androidx.compose.material.icons.outlined.Storefront
import androidx.compose.material.icons.outlined.Visibility
import androidx.compose.material.icons.outlined.VisibilityOff
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Text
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
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.dreamcomfort.admin.BuildConfig
import com.dreamcomfort.admin.data.Api
import com.dreamcomfort.admin.ui.PrimaryButton
import com.dreamcomfort.admin.ui.theme.C
import kotlinx.coroutines.launch

@Composable
fun LoginScreen(onDone: () -> Unit) {
    var email by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var show by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()

    fun submit() {
        if (busy) return
        if (email.isBlank() || password.isBlank()) { error = "ইমেইল আর পাসওয়ার্ড দিন।"; return }
        busy = true; error = null
        scope.launch {
            try {
                val r = Api.login(email, password)
                if (r.ok) onDone() else error = r.error ?: "লগইন হয়নি।"
            } catch (e: Exception) {
                error = e.message ?: "লগইন হয়নি।"
            } finally { busy = false }
        }
    }

    val field = OutlinedTextFieldDefaults.colors(
        focusedBorderColor = C.primary, unfocusedBorderColor = C.input, focusedContainerColor = Color.White, unfocusedContainerColor = Color.White,
    )

    Column(
        Modifier.fillMaxSize().background(Color.White)
            .windowInsetsPadding(WindowInsets.statusBars).windowInsetsPadding(WindowInsets.navigationBars).imePadding()
            .verticalScroll(rememberScrollState()).padding(horizontal = 24.dp),
    ) {
        Spacer(Modifier.height(56.dp))
        Box(Modifier.size(56.dp).clip(RoundedCornerShape(16.dp)).background(C.primary), contentAlignment = Alignment.Center) {
            Icon(Icons.Outlined.Storefront, null, tint = Color.White, modifier = Modifier.size(28.dp))
        }
        Spacer(Modifier.height(22.dp))
        Text("Welcome back", style = MaterialTheme.typography.headlineMedium.copy(fontSize = 28.sp))
        Spacer(Modifier.height(6.dp))
        Text("Dream Comfort admin-এর ইমেইল আর পাসওয়ার্ড দিয়ে লগইন করুন — ওয়েবসাইটের লগইনই।", color = C.muted, fontSize = 14.5.sp, lineHeight = 21.sp)
        Spacer(Modifier.height(28.dp))

        Text("Email", color = C.text2, fontSize = 13.sp, fontWeight = androidx.compose.ui.text.font.FontWeight.SemiBold)
        Spacer(Modifier.height(6.dp))
        OutlinedTextField(
            value = email, onValueChange = { email = it; error = null }, singleLine = true, placeholder = { Text("admin@email.com", color = C.faint) },
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email, imeAction = ImeAction.Next),
            shape = RoundedCornerShape(12.dp), colors = field, modifier = Modifier.fillMaxWidth(),
        )
        Spacer(Modifier.height(14.dp))
        Text("Password", color = C.text2, fontSize = 13.sp, fontWeight = androidx.compose.ui.text.font.FontWeight.SemiBold)
        Spacer(Modifier.height(6.dp))
        OutlinedTextField(
            value = password, onValueChange = { password = it; error = null }, singleLine = true, placeholder = { Text("আপনার পাসওয়ার্ড", color = C.faint) },
            visualTransformation = if (show) VisualTransformation.None else PasswordVisualTransformation(),
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password, imeAction = ImeAction.Done),
            keyboardActions = KeyboardActions(onDone = { submit() }),
            trailingIcon = { IconButton(onClick = { show = !show }) { Icon(if (show) Icons.Outlined.VisibilityOff else Icons.Outlined.Visibility, if (show) "লুকান" else "দেখান", tint = C.muted) } },
            shape = RoundedCornerShape(12.dp), colors = field, modifier = Modifier.fillMaxWidth(),
        )
        if (error != null) {
            Spacer(Modifier.height(10.dp))
            Text(error!!, color = C.red, fontSize = 13.5.sp)
        }
        Spacer(Modifier.height(20.dp))
        PrimaryButton("Sign in", onClick = { submit() }, busy = busy, modifier = Modifier.fillMaxWidth(), height = 52.dp)
        Spacer(Modifier.height(16.dp))
        Row(
            Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(C.primarySoft).padding(12.dp),
            horizontalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Icon(Icons.Outlined.CheckCircle, null, tint = C.primary, modifier = Modifier.size(18.dp))
            Text("একবার লগইন করলেই হবে — অ্যাপ খুললে আর পাসওয়ার্ড চাইবে না। শুধু Log out করলে বা ওয়েবসাইটে পাসওয়ার্ড বদলালে আবার লাগবে।", color = C.primaryDark, fontSize = 13.sp, lineHeight = 19.sp)
        }
        Spacer(Modifier.height(40.dp))
        Row(Modifier.fillMaxWidth().padding(vertical = 20.dp), horizontalArrangement = Arrangement.Center, verticalAlignment = Alignment.CenterVertically) {
            Icon(Icons.Outlined.Lock, null, tint = C.green, modifier = Modifier.size(14.dp))
            Text("  Encrypted · DC Admin v${BuildConfig.VERSION_NAME}", color = C.muted, fontSize = 12.sp)
        }
    }
}
