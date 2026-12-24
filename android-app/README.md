# DC Admin — native Android app

Kotlin + Jetpack Compose. Package `com.dreamcomfort.adminapp` (it installs next to the old
TWA app `com.dreamcomfort.admin`, which can be uninstalled).

## What it does
- **Login once.** It uses the web admin's own email and password, then stays signed in until you
  press Log out (or the password is changed on the website). There is no fingerprint lock.
- **Native screens:**
  - Home: orders, revenue, confirm rate, KPIs, needs attention, latest orders.
  - Orders: search by number, name, phone or IP; filter chips; the AI address chip; the call
    counter (tapping Call counts the attempt and opens the dialer); Booked; the same-device / IP
    flag; the courier note; Confirm; and "আবার পাঠান" when the courier rejected the order.
  - Order detail: progress steps; the customer with their courier success %; Call / WhatsApp /
    copy; the call log with Reset; the AI address panel (check again, put back the old address,
    apply the AI address); the IP / device flag; items and COD; courier status and resend;
    editing the courier note; the timeline; Cancel with a reason; the next-step button.
  - Shipping: shipped per day with a 7-day strip, and confirmed-not-shipped grouped by what is
    holding each order up.
  - Alerts: work waiting, booked call-backs, latest orders, and the notification setting.
  - More: every web-admin section.
- **Other sections** (Products, Analytics, Visitor map, Chat Bot, Settings…) open the web page
  inside the app, already signed in. These will be replaced by native screens step by step.
- **Push:** Firebase Cloud Messaging. The "New order" channel is loud and has Call and Open
  buttons. Pushes arrive even when the app is closed.

The server side lives in the website: `app/api/app/*`, `lib/app-api.ts` and `lib/fcm.ts`.

## Build
```
cd android-app
./gradlew assembleRelease        # → app/build/outputs/apk/release/app-release.apk
```
Needs JDK 17+ and the Android SDK (`local.properties`: `sdk.dir=…`).

**Signing:** `release.keystore` and `keystore.properties` sit on the owner's computer only (they
are in .gitignore). **Keep a backup of both.** Without that key, future versions cannot be
installed as updates.

## Turning on push notifications (once)
1. Go to https://console.firebase.google.com → Add project (for example "dc-admin").
2. Project settings → General → Add app → Android → package `com.dreamcomfort.adminapp`.
3. Take these values from that app's settings and put them in `android-app/firebase.properties`:
   ```
   appId=1:…:android:…
   apiKey=AIza…
   projectId=dc-admin
   senderId=…   (the "Project number")
   ```
   Then build the APK again.
4. Project settings → Service accounts → Generate new private key. Put the whole JSON into the
   Vercel environment variable `FCM_SERVICE_ACCOUNT`, then redeploy.
5. Run `supabase-migration-app.sql` once in Supabase.
