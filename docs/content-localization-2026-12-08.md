# Back to X — Arabic and English content localization

**Date:** 8 December 2026  
**Branch:** \`codex/back-to-x-source-recovery-20261208\`  
**Status:** translation table and private admin translation console are implemented in source control; CI passes; the Edge Function deployment is still pending.

## Translation storage

Migration \`20261208022853_add_service_managed_content_translations\` creates \`public.content_translations\` with a unique key on:

- \`entity_type\`
- \`entity_id\`
- \`field_key\`
- \`locale\` (\`ar\` or \`en\`)

The current allow-listed content types and fields are:

| Content type | Translatable fields |
|---|---|
| Site settings | Hero title/subtitle/description, about text, host name/role |
| Season | Title, description |
| Episode | Title, summary |
| Cast member | Public name, role, biography |
| Poll | Question, description |
| Poll option | Label, description |
| Message | Title, body |
| Site link | Label |
| Sponsor | Public display name |
| Sponsor placement | Title, description |

Audience stories, applications and other user-submitted personal content are intentionally not auto-translated or modified. The original text remains exactly as submitted.

## Security model

- RLS is enabled.
- Direct access is revoked from \`PUBLIC\`, \`anon\` and \`authenticated\`.
- Only the Edge Function's server-side \`service_role\` client reads/writes translations.
- Translation saving validates the entity type, field key, locale, target row ID and maximum text length.
- Admin writes are recorded in the existing audit log.
- The admin translation console uses the existing administrator session flow and shared session token. It does not use or create a public user account.

## Operator workflow

From the existing private admin console, open **مركز الترجمة**. Select a content type, item, field, and locale. Enter the approved translation and save. Saving an empty field removes that language's translation. Public content responses include approved translations as \`field_ar\` and \`field_en\`; clients can use their saved preferred language and fall back to the original source field when no translation exists.

The translation route is served as \`?action=translation-console\` by the existing Edge Function and is marked \`noindex,nofollow\`.

## Release gate

The migration has been applied to Supabase project \`zdwawtqhmfbijgmacayq\`. The updated Edge Function source now includes the translation read/write path and the private translation console, but this updated function has **not** been deployed to Supabase. The updated source passed Deno type-check and the full GitHub Actions suite; the latest preview build also passed after adding cast, sponsors and the privacy-request form. The code commit `81c55dea079b595e14a93d962a11d80bcbfd91dd` is covered by those checks. The source is ready for a controlled Edge Function preview/deployment step, followed by API smoke tests with the current admin login and public content read. Do not describe the production API as translation-enabled until that deployment is verified.
