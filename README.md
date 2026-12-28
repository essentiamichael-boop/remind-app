# Remind App

A responsive installable personal reminder dashboard.

## Current stage
- Responsive dashboard, reminder creation, completion and deletion.
- Light/dark theme preference.
- Local browser storage for the initial preview.
- PWA manifest and service worker shell cache.
- Supabase schema draft in `supabase/migrations/0001_initial_schema.sql`.

## Important
The current browser app stores reminders on this device only. Supabase cloud sync, secure authentication, server-side scheduling and OneSignal push delivery are not connected yet. Do not treat browser notification permission as a scheduled push service.

## Deployment
Static site. Publish the repository root (Netlify publish directory: `.`).

## Backend plan
Use a dedicated Supabase project, enable email/password authentication, apply the SQL migration, and connect the browser using only the project's publishable key. Never expose a service-role or secret key in browser code. Scheduled push delivery must run in a trusted server-side function and use a separate OneSignal app for this project.
