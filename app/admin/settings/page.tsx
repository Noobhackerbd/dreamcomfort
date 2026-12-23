import { getShippingSettings, getStoreSettings, getCarryBeeSettings, getAiSettings, getGeminiSettings, getMetaSettings, getTikTokSettings, getMobileSettings, getBdCourierSettings, getNavIcons } from "@/lib/settings";
import { SettingsForm } from "./SettingsForm";
import { CourierSettings } from "./CourierSettings";
import { getPathaoSettings } from "@/lib/settings";
import { courierInfo } from "@/lib/couriers";
import { NotificationSetup } from "./NotificationSetup";

export const dynamic = "force-dynamic";

export default async function AdminSettings() {
  const [shipping, store, carrybee, ai, gemini, meta, tiktok, mobile, bdcourier, navIcons] = await Promise.all([
    getShippingSettings(),
    getStoreSettings(),
    getCarryBeeSettings(),
    getAiSettings(),
    getGeminiSettings(),
    getMetaSettings(),
    getTikTokSettings(),
    getMobileSettings(),
    getBdCourierSettings(),
    getNavIcons(),
  ]);
  const [pathao, couriers] = await Promise.all([getPathaoSettings(), courierInfo()]);
  // Never send the Pathao secret / password to the browser.
  const pathaoForm = {
    env: pathao.env, clientId: pathao.clientId, username: pathao.username, storeId: String(pathao.storeId || ""),
    defaultWeight: Number(pathao.defaultWeight) || 1, hasSecret: !!pathao.clientSecret, hasPassword: !!pathao.password,
  };

  return (
    <div>
      <h1 className="text-2xl font-bold mb-1">Settings</h1>
      <p className="text-sm dc-muted mb-5">Store, delivery, courier &amp; tracking — all in one place.</p>

      <div className="max-w-2xl mb-5">
        <NotificationSetup />
      </div>

      <CourierSettings active={couriers.active} ready={couriers.ready} pathao={pathaoForm} />

      <SettingsForm shipping={shipping} store={store} carrybee={carrybee} ai={ai} gemini={gemini} meta={meta} tiktok={tiktok} mobile={mobile} bdcourier={bdcourier} navIcons={navIcons} />
    </div>
  );
}
