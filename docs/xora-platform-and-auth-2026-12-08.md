# XORA platform and account implementation

**Date:** 8 December 2026  
**Branch:** \`codex/back-to-x-source-recovery-20261208\`  
**Status:** preview implementation; not production-promoted.

## What was added

- A new multi-page Vite entry at \`/platform/\` without replacing the legacy root site.
- An initial language gate for Arabic and English, with RTL/LTR layout switching.
- A bilingual account interface for sign-up, sign-in, email-based password recovery, profile editing and persistent language preference.
- A dedicated \`public.user_profiles\` table linked to \`auth.users\`.
- An auth-user insert trigger that creates the profile and uses the selected language from signup metadata.
- RLS policies for self-read, self-insert and self-update; no anonymous table access and no self-delete privilege.
- A Back to X content shell wired to the current public Edge Function actions for episodes, stories, polls and applications.
- Node unit tests for locale normalization, writing direction, safe HTML escaping, translated-content fallback, registration validation, story validation and HTTPS URL handling.
- A Vite multi-page build and a GitHub Actions CI workflow.

## Database migration

Migration \`20261208021443_create_user_profiles_and_locale_preferences\` was applied successfully to Supabase project \`zdwawtqhmfbijgmacayq\`.

Verified access:
- RLS enabled on \`public.user_profiles\`.
- \`anon\` has no SELECT privilege.
- \`authenticated\` has SELECT and UPDATE privileges, constrained by \`auth.uid() = id\`.
- Three owner-scoped policies exist for SELECT, INSERT and UPDATE.
- Security advisor findings did not increase; the new profile table does not appear in the existing \`rls_enabled_no_policy\` findings.

No test user was created and no real password or user credential was stored by this implementation.

## Additional API protection

The recovered Edge Function was amended in source control so sponsor impression counters are limited to one event per IP/user-agent fingerprint and placement per 30-minute window. This prevents routine refreshes and basic request loops from inflating sponsor reporting. The updated function has **not** been deployed to Supabase.

## Known blockers

- The Supabase email provider, sender configuration and redirect allow-list still require verification with an actual mailbox.
- The privacy and terms pages are draft operational notices. The legal operator identity, address, contact channel, retention schedule, governing law and approved content license remain outstanding.
- The current programme database has no published episodes, cast, approved stories or sponsors.
- The Arabic and English platform shell is implemented, but admin-managed programme copy still uses the existing single-language columns. Translation fields and controls must be added before describing the content CMS as fully bilingual.
- No end-to-end real-browser test has been completed. Unit tests and Vercel build results are required before any production promotion.

The new route remains noindex and must not replace or be promoted over the current production sites until these blockers are closed.
