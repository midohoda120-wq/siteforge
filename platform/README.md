# XORA platform route

The new bilingual platform shell is served at \`/platform/\`. The working platform name is **XORA**; **Back to X** is the flagship programme inside it.

## Account flow

- First visit presents Arabic/English selection before the visitor enters the platform.
- Sign-up collects display name, email, password and consent, and sends the selected language in Supabase Auth user metadata.
- Supabase Auth manages passwords, email verification and recovery. The app does not implement its own password storage.
- An \`auth.users\` insert trigger creates \`public.user_profiles\`.
- The authenticated user can read/update only their own row under RLS.
- Preferred language is saved in both the profile and browser preference. The interface switches between RTL Arabic and LTR English.
- Public poll/story/application submissions use the existing \`back-to-x-api\` function. Administrator access remains separate.

The frontend contains only the active Supabase publishable key. It does not contain the service-role key or the administrator session secret.

## Build and tests

- \`npm test\` runs the pure domain/validation test suite using Node's built-in test runner.
- \`npm run build\` runs tests and then builds both the existing root page and the new \`/platform/\` route through Vite.
- The route is currently marked \`noindex,nofollow\` and is a preview implementation, not a production promotion.

## Release blockers

1. The privacy and terms pages are explicitly marked as drafts. Add the legal operating entity, address, contact channel, retention periods, governing law and approved publication/submission license before public registration.
2. Confirm Supabase email provider, SMTP sender, site URL and redirect allow-list. The account flow has not yet been validated with a real verification email.
3. The existing programme tables contain no published episodes, cast members, approved stories or sponsors. Do not seed fake content.
4. Arabic/English interface strings are implemented; full translation management for admin-authored episode, cast, poll and sponsor content still needs to be added to the admin workflow and database fields.
5. Complete real-browser/mobile smoke tests for registration, email confirmation, sign-in, password recovery, language persistence, voting, story submission and applications.
