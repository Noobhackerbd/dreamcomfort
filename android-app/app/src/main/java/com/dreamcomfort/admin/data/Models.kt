package com.dreamcomfort.admin.data

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonElement

// Shapes returned by the website's /api/app/* (see lib/app-api.ts on the server).

@Serializable
data class SessionDto(val accessToken: String, val refreshToken: String, val expiresAt: Long = 0)

@Serializable
data class UserDto(val id: String? = null, val email: String = "", val role: String = "owner", val name: String = "")

@Serializable
data class LoginResponse(
    val ok: Boolean = false,
    val error: String? = null,
    val session: SessionDto? = null,
    val user: UserDto? = null,
    val cookieName: String? = null,
)

@Serializable
data class Item(val name: String = "", val qty: Int = 0, val price: Double = 0.0)

@Serializable
data class AddrBrief(val level: String = "", val issues: List<String> = emptyList())

@Serializable
data class RiskBrief(val level: String = "", val text: String = "", val list: List<String> = emptyList())

@Serializable
data class OrderCard(
    val id: String,
    val no: String = "",
    val name: String = "",
    val phone: String = "",
    val address: String = "",
    val district: String = "",
    val total: Double = 0.0,
    val status: String = "",
    val createdAt: String = "",
    val source: String? = null,
    val courier: String = "",
    val tracking: String = "",
    val courierStatus: String? = null,
    val calls: Int = 0,
    val booked: Boolean = false,
    val bookedDate: String? = null,
    val items: List<Item> = emptyList(),
    val addr: AddrBrief? = null,
    val risk: RiskBrief? = null,
    val ipCity: String? = null,
    val courierNote: String = "",
    val notes: String = "",
    val cancelReason: String? = null,
)

@Serializable
data class OrderCounts(val all: Int = 0, val pending: Int = 0, val call_attempt: Int = 0, val confirmed: Int = 0, val shipped: Int = 0)

@Serializable
data class OrdersResponse(
    val ok: Boolean = false,
    val page: Int = 1,
    val total: Int = 0,
    val hasMore: Boolean = false,
    val counts: OrderCounts = OrderCounts(),
    val orders: List<OrderCard> = emptyList(),
)

@Serializable
data class Attention(
    val unshippedLate: Int = 0,
    val bookedDue: Int = 0,
    val noEntry: Int = 0,
    val returnsWaiting: Int = 0,
    val abandoned: Int = 0,
    val support: Int = 0,
)

@Serializable
data class Dashboard(
    val ok: Boolean = false,
    val range: String = "today",
    val orders: Int = 0,
    val change: Int? = null,
    val revenue: Long = 0,
    val confirmRate: Int? = null,
    val bars: List<Int> = emptyList(),
    val pending: Int = 0,
    val confirmed: Int = 0,
    val shippedToday: Int = 0,
    val returnRate30: Int? = null,
    val attention: Attention = Attention(),
    val latest: List<OrderCard> = emptyList(),
    val user: UserDto? = null,
)

@Serializable
data class AddressInfo(
    val level: String = "",
    val issues: List<String> = emptyList(),
    val aligned: String? = null,
    val autoApplied: Boolean = false,
    val before: String? = null,
    val stale: Boolean = false,
)

@Serializable
data class Ratio(val total: Int = 0, val success: Int = 0, val cancelled: Int = 0, val ratio: Int = 0)

@Serializable
data class Activity(val action: String = "", val detail: JsonElement? = null, val by: String = "", val at: String = "")

@Serializable
data class OrderDetail(
    val id: String,
    val no: String = "",
    val status: String = "",
    val createdAt: String = "",
    val source: String? = null,
    val name: String = "",
    val phone: String = "",
    val addressLine: String = "",
    val area: String = "",
    val city: String = "",
    val district: String = "",
    val notes: String = "",
    val courierNote: String = "",
    val courier: String = "",
    val tracking: String = "",
    val courierStatus: String? = null,
    val courierLast: String? = null,
    val subtotal: Double = 0.0,
    val shipping: Double = 0.0,
    val discount: Double = 0.0,
    val total: Double = 0.0,
    val calls: Int = 0,
    val lastCallAt: String? = null,
    val booked: Boolean = false,
    val bookedDate: String? = null,
    val cancelReason: String? = null,
    val items: List<Item> = emptyList(),
    val address: AddressInfo? = null,
    val risk: RiskBrief? = null,
    val ip: String? = null,
    val ipPlace: String? = null,
    val ratio: Ratio? = null,
    val activity: List<Activity> = emptyList(),
)

@Serializable
data class OrderDetailResponse(val ok: Boolean = false, val error: String? = null, val order: OrderDetail? = null)

@Serializable
data class ActionResponse(val ok: Boolean = false, val error: String? = null, val count: Int? = null, val needReason: Boolean? = null)

@Serializable
data class ShipItem(val name: String = "", val qty: Int = 0)

@Serializable
data class ShipRow(
    val id: String,
    val no: String = "",
    val name: String = "",
    val phone: String = "",
    val status: String = "",
    val courier: String = "",
    val tracking: String = "",
    val courierStatus: String? = null,
    val courierLast: String? = null,
    val labelPrinted: Boolean = false,
    val total: Double = 0.0,
    val items: List<ShipItem> = emptyList(),
    val pieces: Int = 0,
    val at: String = "",
    val how: String? = null,
    val by: String? = null,
)

@Serializable
data class DayCount(val d: String = "", val n: Int = 0)

@Serializable
data class ShippingResponse(
    val ok: Boolean = false,
    val date: String = "",
    val today: String = "",
    val days: List<DayCount> = emptyList(),
    val shipped: List<ShipRow> = emptyList(),
    val pending: List<ShipRow> = emptyList(),
)

@Serializable
data class AlertItem(
    val kind: String = "",
    val title: String = "",
    val body: String = "",
    val at: String? = null,
    val orderId: String? = null,
    val tone: String = "gray",
)

@Serializable
data class AlertCounts(val pending: Int = 0, val abandoned: Int = 0, val booked: Int = 0)

@Serializable
data class AlertsResponse(val ok: Boolean = false, val counts: AlertCounts = AlertCounts(), val items: List<AlertItem> = emptyList())
