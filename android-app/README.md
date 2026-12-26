# DC Admin — Android app

Kotlin (WebView + Firebase push). Package `com.dreamcomfort.adminapp` (it installs next to the old
TWA app `com.dreamcomfort.admin`, which can be uninstalled).

## What it does (v1.1)
- **The app *is* the web admin.** It shows www.dreamcomfortbd.com/admin inside the app, so every page and every feature is exactly the same, and it updates the moment the website changes.
- **What the app adds:**
  - Instant **push notifications with the admin's own new-order sound** (`res/raw/new_order.mp3`), even when the phone is locked or the app is closed. Each order notification has Call and Open buttons.
  - When the app is open, the notification is silent, because the admin page plays the sound itself.
  - Stays signed in: the website login cookie lasts 400 days and refreshes by itself.
  - Camera for parcel scanning, file downloads (CSV exports), printing (`window.print`), and WhatsApp / phone links that open the phone's own apps.
- **Login is the website's own login page.** After you sign in, the app reads the session from the page cookie and sends this phone's push token to `/api/app/push`. Signing out on the website turns pushes off for this phone.
- v1.0 had separate native screens. They were removed in favour of the exact web copy.

The server side lives in the website: `app/api/app/push`, `lib/fcm.ts`, and `lib/admin-auth.ts`, which accepts the app's bearer token.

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
