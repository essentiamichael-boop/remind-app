# Remind App

A responsive, installable personal reminder app hosted on GitHub Pages.

## Current implementation

- Reminder creation, editing, completion, and deletion.
- Light/dark appearance preference.
- Local-device storage with Appwrite cloud synchronization.
- Appwrite anonymous sessions (no sign-up screen) and per-user reminder rows.
- Africa/Lagos time-zone handling.
- PWA manifest, offline app-shell caching, and service-worker notification event handling.
- Mobile navigation with tap-away dismissal.
- One-tap ChatGPT reminder links: opening a validated reminder link creates a reminder locally and syncs it to Appwrite when connected.

## Important status notes

The browser app can request notification permission, but that alone does not schedule or deliver reminders. The service worker now has the receiver needed for Web Push messages, but a trusted push sender, subscription storage, VAPID configuration, and scheduled delivery still need to be deployed and tested.

A no-custom-connector fallback is implemented: ChatGPT can prepare a secure, validated app link that creates a reminder when the user opens it. This is a one-tap handoff, not a silent API action. A direct ChatGPT app/API connection is not yet connected. Do not treat the app as fully automated until a real push notification is received on a device.

## Data and privacy

The app uses an Appwrite anonymous identity stored by the browser SDK. Reminders are queried by that identity and are protected by Appwrite row-level permissions. Because this is anonymous/device-based identity, clearing browser data or changing devices can make the original reminder account inaccessible. This is not account recovery.

## Deployment

The frontend is served from the repository root through GitHub Pages. The netlify.toml file is retained only for optional static hosting; GitHub Pages is the active deployment.

## Free-tier architecture target

- GitHub Pages for the static PWA.
- Appwrite free tier for anonymous identity and reminder storage.
- Cloudflare Workers/Cron Triggers for a secure API and scheduled push dispatch, subject to current free-plan quotas.
- Web Push for background notifications on supported browsers/devices.

Never place Appwrite API keys, VAPID private keys, or other server secrets in browser JavaScript or the public repository.

## ChatGPT reminder link format

Use the app URL with `addReminder=1`, plus URL-encoded `title`, `date` (`YYYY-MM-DD`), `time` (`HH:MM`), and optional `description` parameters. The app validates the fields, clears the query from the browser address bar, creates the reminder with source `chatgpt`, and then syncs it through the signed-in anonymous Appwrite session. ChatGPT must use the Africa/Lagos time zone when resolving relative dates and times.
