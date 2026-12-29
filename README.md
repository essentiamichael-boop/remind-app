# Remind App

A responsive, installable personal reminder app hosted on GitHub Pages.

## Current implementation

- Reminder creation, editing, completion, and deletion.
- Light/dark appearance preference.
- Local-device storage with private cloud synchronization.
- Appwrite anonymous sessions (no sign-up screen) for device identity.
- Cloudflare Worker API derives the owner from a validated Appwrite JWT; the browser cannot choose another user's owner ID.
- Cloudflare D1 stores reminder records, browser push subscriptions, native FCM tokens, device-link codes, identity links, and delivery state.
- Africa/Lagos time-zone handling.
- PWA manifest, offline app-shell caching, and service-worker Web Push handling.
- Mobile navigation with tap-away dismissal.
- One-tap ChatGPT reminder links: opening a validated link creates a reminder in the app and saves it to the private cloud.

## Important status notes

The browser PWA's Web Push path has been tested on Android Chrome. The native Android FCM path is implemented in code but still needs the Firebase project configuration and service-account secret before a native test alert can be verified.

A no-custom-connector fallback is implemented: ChatGPT can prepare a secure, validated app link that creates a reminder when the user opens it. This is a one-tap handoff, not a silent ChatGPT API action. A direct ChatGPT app/API connection is not yet enabled on this Free-plan setup.

## Data and privacy

Appwrite anonymous authentication identifies each device's private session. A one-time, expiring device-link code maps the Android session to the existing PWA owner so both installations use the same private reminders. The Worker validates the short-lived Appwrite JWT on every private API request and derives the owner ID from the verified account response; the client never submits an owner ID. Reminder data is stored in D1 under that verified owner ID. This is the server-side boundary that prevents one device account from reading or changing another account's reminders.

The Appwrite reminder_db / reminders table created during the earlier build is retained but is no longer the active reminder store. It was empty during the migration and is left untouched as a legacy resource.

Because identity is anonymous/device-based, clearing browser data or changing devices can make the original account inaccessible. This is not account recovery.

## Deployment

The frontend is served from the repository root through GitHub Pages. The netlify.toml file is retained only for optional static hosting; GitHub Pages is the active deployment.

## Free-tier architecture

- GitHub Pages for the static PWA.
- Appwrite free tier for anonymous device identity.
- Cloudflare Worker remind-notifier for authenticated reminder CRUD and push delivery.
- Cloudflare D1 for reminder data, push subscriptions, the VAPID key pair, and delivery deduplication.
- A one-minute Cron Trigger checks due reminders. Delivery is near-time, not guaranteed to the exact second. The Worker intentionally processes a small amount per run to stay within free CPU limits, so multiple due reminders/devices can add delay.
- Web Push for background notifications on supported browsers/devices.

The VAPID private key is generated server-side and stored only in the private D1 database. It is never sent to the browser or committed to this repository. Never put Appwrite API keys or other server secrets in browser JavaScript or the public repository.

## ChatGPT reminder link format

Use the app URL with addReminder=1, plus URL-encoded title, date (YYYY-MM-DD), time (HH:MM), and optional description parameters. The app validates the fields, clears the query from the browser address bar, creates the reminder with source chatgpt, and then saves it through the authenticated Worker API. ChatGPT must use the Africa/Lagos time zone when resolving relative dates and times.


## Android app (Capacitor)

The Android edition is being prepared alongside the existing PWA. It uses Capacitor 9 with app ID `com.essential.remind` and app name `Remind`. The web app is built into `dist/` and bundled into the Android WebView; the existing GitHub Pages PWA remains unchanged.

- `capacitor.config.json` is the source configuration for the native wrapper.
- `.github/workflows/build-android.yml` builds a debug APK on GitHub Actions when relevant app files change or when manually triggered.
- The first APK is a development build. It is not yet the final signed distribution build.
- Native notification channels and selectable sounds are implemented in the Android wrapper. Firebase credentials and persistent release-signing secrets are still required before the APK is ready for normal use. Do not distribute the temporary debug APK.
- Because the Android app bundles its web interface, web-interface changes require a newly built APK and installation update. Backend changes remain server-side and do not require an APK update.

## Notification service

The worker.js service is deployed as remind-notifier.essentiamichael.workers.dev and runs a one-minute Cron Trigger. It validates Appwrite JWTs before accepting reminder changes or push subscriptions. The app's Enable notifications control requests permission, registers the browser's Web Push subscription, and sends a test alert.

Background delivery depends on browser/device Web Push support. On iPhone/iPad, the app generally needs to be installed to the Home Screen and notification permission granted. Power-saving modes, revoked permission, offline devices, and browser restrictions can delay or prevent delivery.


## Native Android notifications and account linking

The Android wrapper uses Capacitor 9 and the official Capacitor Push Notifications plugin. The build workflow generates four bundled notification tones and creates Android notification channels for Standard tone, Soft chime, Classic bell, and Digital tone. Android notification channels are managed by Android; once a channel is created, its sound is controlled by Android and a changed sound selection applies through the matching channel for future alerts.

### Firebase setup required for real Android push delivery

Android push uses Firebase Cloud Messaging (FCM). To enable it:

1. Create a Firebase project in the Firebase Console.
2. Add an Android app with package name `com.essential.remind`.
3. Download the Android `google-services.json` configuration file and place it in the repository root. It is Firebase client configuration, not a service-account private key; restrict its API key to this Android app.
4. Create a Firebase service account key with permission to send Firebase Cloud Messaging messages.
5. In Cloudflare, open Workers & Pages → `remind-notifier` → Settings → Variables and Secrets, add a secret named `FCM_SERVICE_ACCOUNT_JSON`, and paste the complete service-account JSON as its value. Never commit this JSON or paste its private key into source files.

The Worker sends native FCM notifications using that secret. The existing Web Push/VAPID path remains active for the browser PWA.

### Linking the PWA and Android app

The PWA can generate a one-time 12-character device-link code from Settings. Enter it in Settings in the Android app within 10 minutes. The Worker maps the Android anonymous Appwrite identity to the existing private reminder owner; it does not expose or move another user's reminders. The code can only be used once.

### Signing and updates

The automated workflow currently creates a debug APK. Do not treat it as the final distributable build. Before installing the first APK for normal use, add these two GitHub repository Actions secrets: `ANDROID_KEYSTORE_BASE64` and `ANDROID_KEYSTORE_PASSWORD`. The key alias is fixed in the workflow as `remind-release`. The project owner must add them under Settings → Secrets and variables → Actions. The workflow then creates a signed release APK with a stable signing identity and increments its Android version code on each build. Keep the keystore backup and password private and backed up; losing the keystore prevents in-place updates.
