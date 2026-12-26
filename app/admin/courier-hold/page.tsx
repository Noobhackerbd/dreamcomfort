// Admin → কুরিয়ার Hold: order cards the courier has put on hold (same cards as Orders → On Hold).
import AdminOrders from "../orders/page";

export const dynamic = "force-dynamic";

export default function CourierHold({ searchParams }: { searchParams: { q?: string; page?: string; from?: string; to?: string } }) {
  return AdminOrders({ searchParams: { ...searchParams, status: "courier_hold" } });
}
