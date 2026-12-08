# Back to X

Back to X is a story-led relationship and conversation format built around unfinished relationships, honest choices, and what happens next. The product is intended to grow into a bilingual Arabic/English platform, with **Back to X** as a flagship programme rather than a single-purpose landing page.

## Repository status

This repository began as the earlier `siteforge` website implementation. The active Supabase Edge Function was recovered from the live Back to X project into `supabase/functions/back-to-x-api/index.ts` on 8 December 2026 so the deployed backend can be reviewed and version-controlled.

**Important:** the Vercel deployments currently have no verified Git source mapping to this repository, and the old root website/API files are not proven to match the active deployments. This branch is a source-recovery and production-audit branch, not an instruction to redeploy the old website.

## Current architecture

- **Website hosting:** Vercel projects `back-to-x-live` and `back-to-x-immersive`.
- **Backend:** Supabase project `zdwawtqhmfbijgmacayq`.
- **API:** Supabase Edge Function `back-to-x-api`.
- **Database:** PostgreSQL with RLS enabled for the public application tables.
- **Media:** Supabase Storage bucket `back-to-x-media`, configured for public programme imagery and image files only.
- **Administration:** a custom administrator session flow implemented in the Edge Function; public visitors do not receive administrator privileges.

## Source layout

- `supabase/functions/back-to-x-api/index.ts` — recovered deployed API source (version 25 at recovery).
- `supabase/config.toml` — Supabase CLI function configuration.
- `docs/production-readiness-2026-12-08.md` — verified production inventory, security findings, and release blockers.
- `functions/api/` and the root static-site files — legacy implementation; treat as historical until reconciled against the deployed Vercel source.

## Release rules

1. Never deploy this repository to the existing Vercel production domains until the current frontend source and route structure have been reconciled.
2. Never expose or commit Supabase service-role credentials or administrator passwords.
3. Keep administrator-only database operations behind the Edge Function's verified session token.
4. Keep RLS enabled. Do not add broad anonymous policies to silence dashboard warnings.
5. Require format/type checks and end-to-end smoke tests before backend releases.
6. Do not publish fabricated seasons, episodes, cast members, sponsors, testimonials, or programme results.

See [the production readiness audit](docs/production-readiness-2026-12-08.md) before making deployment changes.
