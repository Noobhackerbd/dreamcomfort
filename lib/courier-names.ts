// lib/courier-names.ts — courier names shared by server and browser code.
export type CourierName = "CarryBee" | "Pathao";
export const COURIER_NAMES: CourierName[] = ["CarryBee", "Pathao"];

/** A parcel booked through one of our courier integrations (not a hand-typed courier). */
export const isOurCourier = (c?: string | null): c is CourierName => c === "CarryBee" || c === "Pathao";

/** What the order screens need to know: which courier is switched on, which are set up. */
export interface CourierInfo {
  active: CourierName;
  ready: Record<CourierName, boolean>;
}

export const COURIER_ICON: Record<CourierName, string> = { CarryBee: "🐝", Pathao: "🛵" };
