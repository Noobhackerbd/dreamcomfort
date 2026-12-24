package com.dreamcomfort.admin

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import app.cash.paparazzi.DeviceConfig
import app.cash.paparazzi.Paparazzi
import com.dreamcomfort.admin.data.*
import com.dreamcomfort.admin.ui.Nav
import com.dreamcomfort.admin.ui.TopBar
import com.dreamcomfort.admin.ui.screens.*
import com.dreamcomfort.admin.ui.theme.C
import com.dreamcomfort.admin.ui.theme.DCTheme
import org.junit.Rule
import org.junit.Test

class ScreensTest {
    @get:Rule val paparazzi = Paparazzi(deviceConfig = DeviceConfig.PIXEL_5, maxPercentDifference = 1.0)

    private val nav = Nav({}, { _, _ -> }, {}, {}, {})
    private val now = java.time.Instant.now()
    private fun ago(min: Long) = now.minusSeconds(min * 60).toString()

    private val orders = listOf(
        OrderCard("1", "DC-14258", "রাহিমা আক্তার", "8801712345678", "বাসা ১২, মিরপুর ১০", "Dhaka", 1089.0, "pending", ago(2), "landing", "", "", null, 0, false, null,
            listOf(Item("Premium Pregnancy Pillow", 1)), AddrBrief("ok"), null, "Dhaka"),
        OrderCard("2", "DC-14256", "সুমি বেগম", "8801812345678", "Bogura", "Bogura", 910.0, "pending", ago(41), "facebook", "", "", null, 2, false, null,
            listOf(Item("Maternity Belt", 1)), AddrBrief("weak"), RiskBrief("risk", "একই ডিভাইস · ৩টা অর্ডার · ১ রিটার্ন"), null, "আসার আগে ফোন দিবেন"),
        OrderCard("3", "DC-14236", "শিল্পী রানী", "8801912345678", "Narsingdi", "Narsingdi", 1119.0, "confirmed", ago(360), null, "pathao", "DS24", "cancelled", 0, false, null,
            listOf(Item("Pregnancy Pillow", 1)), AddrBrief("ok")),
    )

    @Composable private fun Frame(content: @Composable () -> Unit) = DCTheme { Column(Modifier.fillMaxSize().background(C.bg)) { content() } }

    @Test fun login() = paparazzi.snapshot { DCTheme { LoginScreen(onDone = {}) } }

    @Test fun home() = paparazzi.snapshot {
        Frame {
            HomeBody(Dashboard(true, "today", 42, 12, 41580, 74, listOf(2, 3, 2, 5, 6, 4, 3, 7, 6, 8, 9, 5), 9, 31, 34, 13,
                Attention(unshippedLate = 22, bookedDue = 3, noEntry = 2), orders), "today", {}, nav)
        }
    }

    @Test fun orders() = paparazzi.snapshot {
        Frame {
            TopBar("Orders")
            Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) { orders.forEach { OrderCardView(it, nav) {} } }
        }
    }

    @Test fun detail() = paparazzi.snapshot {
        val o = OrderDetail("1", "DC-14258", "pending", ago(30), "landing", "রাহিমা আক্তার", "8801712345678", "বাসা ১২, রোড ৫, ব্লক সি, মিরপুর ১০", "", "", "Dhaka",
            courierNote = "আসার আগে ফোন দিবেন", total = 1089.0, shipping = 90.0, calls = 2, lastCallAt = ago(20),
            items = listOf(Item("Premium Pregnancy Pillow (Sky)", 1, 999.0)),
            address = AddressInfo("ok", autoApplied = true, before = "মিরপুর ১০ ব্লক সি রোড ৫ বাসা ১২ ঢাকা"), ipPlace = "Dhaka, Dhaka Division", ratio = Ratio(12, 11, 1, 92))
        Frame {
            TopBar(o.no, sub = "24 Dec, 9:42 PM · landing", onBack = {})
            Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Stepper(o.status); CustomerCard(o, null, {}, {}); AddressCard(o, null, {}, {}, {}, {}); ItemsCard(o)
            }
        }
    }
}
