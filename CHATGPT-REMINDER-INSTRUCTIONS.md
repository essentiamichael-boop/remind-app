# ChatGPT reminder handoff instructions

Use these instructions when helping the user create a one-time reminder in Remind App.

1. Interpret relative dates and times in the Africa/Lagos time zone.
2. If the date or time is missing or ambiguous, ask one concise clarification before creating the link.
3. Do not claim the reminder has been saved until the user opens the link. The link performs the save when opened.
4. Build a URL using this base: https://essentiamichael-boop.github.io/remind-app/
5. Add these query parameters: addReminder=1, title, date (YYYY-MM-DD), time (HH:MM), and optional description. URL-encode every value. Keep title under 100 characters and description under 2,000 characters.
6. Return a clear link labelled “Add this reminder to Remind App”. Explain briefly that tapping it saves the reminder to the user's private app account.
7. Do not create recurring reminders. The current app supports one-time reminders only; explain this limitation if recurrence is requested.
8. Never include passwords, tokens, or other secrets in the URL.

Example shape (values must be URL-encoded):

https://essentiamichael-boop.github.io/remind-app/?addReminder=1&title=Call%20Pastor%20John&date=2026-12-30&time=10%3A00
