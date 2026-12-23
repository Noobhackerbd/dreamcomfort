// lib/couriers.ts — one place that picks the courier integration (CarryBee or Pathao).
// New parcels go to the courier switched on in Settings; an order that already has a
// parcel always talks to the courier it was booked with (orders.courier).
import "server-only";
import { getCourierChoice } from "@/lib/settings";
import { createParcel, getParcelStatus, carrybeeConfigured, type CarryBeeParcelInput, type CarryBeeResult } from "@/lib/carrybee";
import { createPathaoParcel, getPathaoStatus, pathaoConfigured } from "@/lib/pathao";
import { isOurCourier, type CourierInfo, type CourierName } from "@/lib/courier-names";

export { isOurCourier, type CourierName, type CourierInfo };

export async function activeCourier(): Promise<CourierName> {
  return (await getCourierChoice()).active;
}

export async function courierConfigured(c: CourierName): Promise<boolean> {
  return c === "Pathao" ? pathaoConfigured() : carrybeeConfigured();
}

export async function courierInfo(): Promise<CourierInfo> {
  const [active, cb, pt] = await Promise.all([activeCourier(), carrybeeConfigured(), pathaoConfigured()]);
  return { active, ready: { CarryBee: cb, Pathao: pt } };
}

export function createParcelVia(c: CourierName, input: CarryBeeParcelInput): Promise<CarryBeeResult> {
  return c === "Pathao" ? createPathaoParcel(input) : createParcel(input);
}

/** Live status of a parcel from the courier it was booked with. */
export function parcelStatusVia(c: string | null | undefined, consignmentId: string) {
  return c === "Pathao" ? getPathaoStatus(consignmentId) : getParcelStatus(consignmentId);
}
