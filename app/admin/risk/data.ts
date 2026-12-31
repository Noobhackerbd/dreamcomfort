import "server-only";
export { getRiskModel, getRiskModelStats, getRiskSettings } from "@/lib/settings";
import { getSmsConfig } from "@/lib/sms";
/** Is SMS sending switched on at all (Admin → SMS)? */
export async function getSmsConfigSafe(): Promise<boolean> {
  try { return !!(await getSmsConfig()).enabled; } catch { return false; }
}
