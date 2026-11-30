# 1145 — iOS & Android release runbook

The native apps are the web app (`dist`) packaged with Capacitor 8. This is
what to do on your own machine to build, configure and ship them.

You need: **Android Studio** (JDK 17+, Android SDK 36) for Android, and a
**Mac with Xcode 16+** plus an Apple Developer account for iOS.

---

## 1. App identity

| Field | Value | Where |
| --- | --- | --- |
| App ID / bundle ID | `io.lifestyle1145.app` | `capacitor.config.ts`, `android/app/build.gradle`, Xcode target |
| Name under the icon | `1145` | `capacitor.config.ts`, `strings.xml`, `Info.plist` |
| App link scheme | `io.lifestyle1145.app://` | `AndroidManifest.xml`, `Info.plist` (CFBundleURLTypes) |

The app ID **can never change** after the first store upload.

## 2. Versions — bump before every upload

- **Android** `android/app/build.gradle`: `versionCode` (integer, +1 on every
  upload, even to internal testing) and `versionName` (e.g. `1.0.1`).
- **iOS** Xcode → target → General: *Version* (`MARKETING_VERSION`) and
  *Build* (`CURRENT_PROJECT_VERSION`, +1 on every upload).

## 3. Icon and splash screen

Every icon and splash image of the website and the apps is generated
from the logo in `public/logo.png` (the 1145 sphere):

```bash
node scripts/generate-brand-assets.mjs
```

For a new logo, replace `public/logo.png` (keep its background transparent)
and run the script again.

## 4. Supabase settings (once)

1. **Authentication → URL Configuration → Redirect URLs**: add
   `io.lifestyle1145.app://**`. Google/Facebook sign-in in the apps returns
   there (without it Supabase falls back to the website).
2. Run `20261001140000_push_notifications.sql` and
   `20261001150000_account_deletion_requests.sql` (in `supabase/migrations`)
   in the SQL Editor.
3. Create the push secret (any long random string, same value twice):
   ```sql
   select vault.create_secret('<random string>', 'push_webhook_secret');
   ```
   ```bash
   npx supabase secrets set PUSH_WEBHOOK_SECRET=<same random string> --project-ref hipomusjocacncjsvgfa
   ```
4. Deploy the functions touched for the apps:
   ```bash
   npx supabase functions deploy send-push social-oauth social-oauth-callback fintech-deposit fintech-link-card merchant-subscription payfast-payment --project-ref hipomusjocacncjsvgfa
   ```

## 5. Push notifications

Every in-app notification (UC rewards, orders, …) is also pushed to the
user's phones. Devices register after sign-in (`src/lib/push.ts`); the
`send-push` function delivers via Firebase (Android) and Apple (iOS).

**Android (Firebase Cloud Messaging)**
1. Firebase console → add an Android app with package `io.lifestyle1145.app`.
2. Download `google-services.json` into `android/app/` (the build applies
   the Google services plugin automatically when the file exists).
3. Project settings → Service accounts → *Generate new private key*, then:
   ```bash
   npx supabase secrets set FIREBASE_SERVICE_ACCOUNT="$(cat service-account.json)" --project-ref hipomusjocacncjsvgfa
   ```

**iOS (Apple Push Notification service, no Firebase SDK needed)**
1. Apple Developer → Keys → create a key with *Apple Push Notifications
   service (APNs)*; note the Key ID and your Team ID; download the `.p8`.
2. ```bash
   npx supabase secrets set APNS_KEY_P8="$(cat AuthKey_XXXX.p8)" APNS_KEY_ID=XXXX APNS_TEAM_ID=YYYY --project-ref hipomusjocacncjsvgfa
   ```
   Add `APNS_PRODUCTION=true` once you test TestFlight / App Store builds
   (debug builds from Xcode use Apple's sandbox).
3. In Xcode, the target already uses `App/App.entitlements` (push). Under
   *Signing & Capabilities* confirm **Push Notifications** shows, and select
   your team.

Test: sign in on a phone, allow notifications, then trigger a reward (e.g.
daily check-in); a push arrives within seconds.

## 6. Sign-in, account connections and payments in the apps

- Google / Facebook **sign-in** and Facebook / Instagram **account
  connection** open in the system browser (both providers block sign-in
  inside app web views) and come back through `io.lifestyle1145.app://`.
- **PayFast** payments open in the system browser via `1145.io/pay`, and
  PayFast returns to `1145.io/app-return`, which reopens the app on the
  right page. Deploy the website before shipping an app that relies on it.
- **Paid UC tiers are not sold in the apps.** Apple and Google require their
  own in-app purchase for digital subscriptions, so the apps show tiers and
  referral progress only (no prices or buy buttons). Tiers bought on
  1145.io apply in the apps too.

## 7. Permissions declared

| | Android | iOS (purpose text in Info.plist) |
| --- | --- | --- |
| Location (nearby stores, rides, deliveries) | fine + coarse | When in use |
| Camera (profile, products, posts, KYC) | `CAMERA` | `NSCameraUsageDescription` |
| Photos | system photo picker on Android 13+; `READ_EXTERNAL_STORAGE` only up to Android 12 | library read + add |
| Notifications | `POST_NOTIFICATIONS` | asked at sign-in |
| Face ID (biometric sign-in) | — | `NSFaceIDUsageDescription` |

Declare the same in Play Console → **Data safety** and App Store Connect →
**App Privacy**.

## 8. Store listing requirements

- Privacy policy: `https://1145.io/privacy` · Terms: `https://1145.io/terms`
- **Account deletion** (required by both stores): Settings / Profile →
  Delete account records a request in `account_deletion_requests`
  (migration `20261001150000_account_deletion_requests.sql`) and signs the
  user out. Process pending requests within 30 days (delete the user in
  Supabase → Authentication after keeping any records the law requires),
  then set the request's status to `completed`.
- App Review: provide a test account (email + password) with sample data.
- Wording: avoid presenting UCoin as cryptocurrency or "mining" crypto on
  the device; it is a loyalty reward (Apple guideline 3.1.5).

## 9. Build & upload

```bash
git pull
npm ci
npm run build
npx cap sync
npx cap open android   # Build → Generate Signed Bundle → .aab → Play Console (internal testing first)
npx cap open ios       # Product → Archive → Distribute → App Store Connect (TestFlight first)
```

### Android without Android Studio

The release build signs itself when `android/keystore.properties` exists
(`storeFile`, `storePassword`, `keyAlias`, `keyPassword`; the file is not in
git). With `JAVA_HOME` and `ANDROID_HOME` set:

```bash
npm run build
npx cap sync
cd android
./gradlew assembleRelease bundleRelease
```

- `android/app/build/outputs/apk/release/app-release.apk`: the installable
  file for direct download (your own website).
- `android/app/build/outputs/bundle/release/app-release.aab`: the upload for
  Play Console.

Both are signed with the same key. Phones only accept an update signed with
the key of the installed app, so the website APK must always be signed with
this keystore. On Play, enrol in Play App Signing with this key as the upload
key; the Play copy is then re-signed by Google, so a phone cannot update a
website install from Play (or the reverse) without uninstalling first.

Keep the Android upload keystore and its passwords safe: losing them
means you cannot update the app.

The Driver and Orders apps work the same way: `android-driver/` and
`android-orders/` each have their own `keystore.properties` (keys
`1145-driver-release.jks` and `1145-orders-release.jks` in
`~/.android`). Build them after `npm run driver:sync` / `npm run orders:sync`.

The Logistics and Merchant apps keep their key next to the project:
`android-logistics/` and `android-merchant/` each hold `release.jks` and
`keystore.properties` (both git-ignored, so back them up). Build them after
`npm run logistics:sync` / `npm run merchant:sync`. 1145 Merchant
(`io.lifestyle1145.merchant`) is the full merchant dashboard with the order
console and POS; links to the rest of 1145 open the website.

## 10. Direct downloads (1145.io/downloads)

The downloads page offers the three Android APKs and the iPhone TestFlight
links, and gives every signed-in user a share link
(`1145.io/downloads?ref=<referral code>`). Inside the store apps the download
buttons are hidden (Play and Apple do not allow offering installs from
outside the store); only the share link shows.

1. Run `20261026120000_app_install_referrals.sql`. It creates the public
   `app-downloads` bucket (admins upload), the `app_install_referral` reward
   rule (200 UC, at most 20 a day per sharer) and `claim_app_install`.
2. Before each release build, bump the app's version (Android refuses to
   install an update over the old app unless `versionCode` is higher):
   ```bash
   npm run android:bump -- driver            # or app / orders; optional versionName after it
   ```
   After the build, upload the signed APKs to the `app-downloads`
   bucket (Supabase → Storage), replacing the old files:

   | Upload | Built at |
   | --- | --- |
   | `1145.apk` | `android/app/build/outputs/apk/release/app-release.apk` |
   | `1145-driver.apk` | `android-driver/app/build/outputs/apk/release/app-release.apk` |
   | `1145-orders.apk` | `android-orders/app/build/outputs/apk/release/app-release.apk` |
   | `1145-logistics.apk` | `android-logistics/app/build/outputs/apk/release/app-release.apk` |
   | `1145-merchant.apk` | `android-merchant/app/build/outputs/apk/release/app-release.apk` |
   | `1145-provider.apk` | `android-provider/app/build/outputs/apk/release/app-release.apk` |
   | `1145-lease.apk` | `android-lease/app/build/outputs/apk/release/app-release.apk` |
   | `xixlv.apk` | `android-xixlv/app/build/outputs/apk/release/app-release.apk` |

   Use `npm run provider:sync`, `npm run lease:sync` or `npm run xixlv:sync` before assembling
   each release. Each project uses its own `keystore.properties` and signing key.
   For these three apps, the public manifest enables the Android link on the downloads page.
   Publish a manifest entry only after verifying that the corresponding signed APK is public.

   Publish the version manifest after the APKs are available:
   ```bash
   npm run android:manifest -- --notes driver="Faster loading"   # add --required driver to force it
   ```
   and upload `release/versions.json` to the same bucket. Each Android app
   checks it on launch, when brought back to the foreground and every 6 hours
   (`src/lib/nativeUpdate.ts`), and shows "<app> <version> is available" with
   an **Update** button. Update opens the APK; when it has downloaded, the user
   taps it and **Install**, and Android replaces the app in place, keeping the
   sign-in and data. With `--required`, older installs show a dialog that
   cannot be dismissed until they update; use it for breaking changes only.

   An in-place update requires the same signing certificate as the existing APK.
   If the historical signing key is unavailable, keep the existing APK and its
   update entry. Publish the new build under a versioned filename and add an entry
   under `downloads.<app>` in the manifest with `file`, `versionCode`, `versionName`
   and `requiresReinstall: true`. The downloads page will show the latest build
   with a fresh-install notice.

   Play and App Store copies update through their stores. If the apps go on
   Play with Play App Signing, those installs cannot take the website APK, so
   hide this prompt for them before publishing there.

3. iPhone: in App Store Connect → TestFlight, create an external group with a
   public link, then set `VITE_TESTFLIGHT_URL` (1145) and
   `VITE_DRIVER_TESTFLIGHT_URL` (1145 Driver) for the website build. Without
   them the page shows "iPhone: coming soon". TestFlight builds expire after
   90 days, so upload a new one before then.

**The reward.** A download cannot be verified, so the sharer is paid when the
friend signs in on any of the apps for the first time: the app calls
`claim_app_install`, which pays once per account and once per device, only
for accounts created in the last 14 days. A friend who signed up with the
sharer's code is credited automatically; anyone else is asked once for an
invite code after signing in.

## XIXLV standalone mobile app

XIXLV has the bundle ID `io.lifestyle1145.xixlv` on Android and iOS. The app
opens the signed-in catalogue challenges and staff workspace. Staff permissions and MFA are
enforced by Supabase. Existing 1145 accounts sign in with email and password.
Account creation and password reset use the 1145 website.

Build and sync Android from the repository root:

```powershell
npm run xixlv:sync
Push-Location android-xixlv
.\gradlew.bat :app:assembleDebug
Pop-Location
```

The debug APK is under `android-xixlv/app/build/outputs/apk/debug/`.
Use the XIXLV store signing credentials for a distribution build. For iOS, use
`npm run xixlv:sync:ios` and `npm run xixlv:open:ios` on macOS with Xcode,
then configure the signing team for `ios-xixlv`.

Apply the XIXLV migrations through `20261129170000_xixlv_spotlight_and_wishlist.sql`
before deploying the new web or mobile build. The app shares catalogue
challenge progress with the web experience. The staff workspace supports
internal review only.
