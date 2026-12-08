# Back to X — production readiness audit

**Audit date:** 8 December 2026 (Africa/Cairo)  
**Scope:** the Back to X Vercel projects, Supabase project, deployed Edge Function, and accessible Git repositories.  
**Change made:** a separate Git branch was created to recover the active Edge Function source. No production deployment, production database mutation, or REGNE change was performed.

## 1. Verified infrastructure

### Vercel

| Project | Production alias | Latest observed deployment |
|---|---|---|
| `back-to-x-live` | `https://back-to-x-live.vercel.app` | READY, target `production` |
| `back-to-x-immersive` | `https://back-to-x-immersive.vercel.app` | latest READY deployment is a preview; a separate earlier deployment is marked `production` |

The live project also has the alias `back-to-x-live-back-to-x.vercel.app`. The immersive project also has `back-to-x-immersive-back-to-x.vercel.app`.

One older live deployment failed because Vercel could not find the `vite` executable in a one-file deployment. A later deployment is READY and is assigned to the production target. The failed deployment is not the current production deployment.

### Supabase

- Project: `back-to-x` (`zdwawtqhmfbijgmacayq`).
- Region: `eu-west-1`.
- Database: PostgreSQL 17.6.
- Status: `ACTIVE_HEALTHY`.
- Edge Function: `back-to-x-api`, ACTIVE, deployed version 25 at the time of audit.
- Storage bucket: `back-to-x-media`, public, maximum 8 MiB, MIME allowlist JPG/PNG/WebP.

### Database inventory

The public schema contains 22 tables covering site settings, seasons, episodes, cast, applications, stories, polls/options/votes, messages, links, media, administrators/sessions/login attempts, rate limits, audit logs, privacy requests, sponsors/placements, analytics, and a legacy votes table.

All listed public tables have RLS enabled. The only anonymous/authenticated table grant observed is SELECT on `site_links`; its only RLS policy limits reads to `active = true`. Other table grants observed were for `service_role`.

Three SECURITY DEFINER routines were inspected:
- `admin_save_poll_with_options`
- `consume_public_rate_limit`
- `record_sponsor_placement_event`

For all three, PostgreSQL reports that `anon` and `authenticated` cannot EXECUTE, while `service_role` can. Their ACLs are restricted to the database owner and `service_role`. No permission change was needed. Do not grant EXECUTE to PUBLIC/anon/authenticated.

The Supabase security advisor reports an informational `rls_enabled_no_policy` finding for 21 tables. This aligns with the observed access design: direct public table access is not granted, and the Edge Function uses the server-side service role after validating requests. Adding anonymous policies would weaken that design. The health advisor returned no findings.

## 2. Existing application capabilities

The deployed Edge Function currently provides:
- Public content reads for published seasons, episodes, cast, approved stories, active polls, messages, site links, and active sponsor placements.
- Application submissions with age, email, minimum-story-length, and consent validation.
- Story submissions with moderation consent and pending-review status.
- Privacy-request submissions for access, correction, deletion, or withdrawal.
- Poll voting with poll/option validation, unique-vote enforcement, and request/session rate limits.
- Analytics event collection with event allowlisting, path/referrer sanitization, and rate limits.
- An administrator sign-in flow using PBKDF2-SHA256 (210,000 iterations), random session tokens, hashed stored tokens, an eight-hour session expiry, failed-login throttling, and mandatory password-change enforcement when configured.
- Administrator controls for programme content, applications, stories, polls, messages, links, media, sponsors, placements, privacy-request status, and audit records.

The Edge Function source contains no hard-coded service-role key or JWT-like credential. Runtime secrets are read from Supabase environment secrets.

## 3. Release blockers and product gaps

### P0 — establish a reliable source of truth

The accessible GitHub repository `midohoda120-wq/siteforge` has a last observed main-branch commit dated 13 September 2026. Its root website and `functions/api` implementation are not aligned with the active December Edge Function API contract. The two current Vercel projects do not expose a verified Git source mapping to that repository. The Vercel deployment file retrieval interface also truncated large HTML source files during this audit.

The currently deployed Edge Function was recovered into this branch, but the complete deployed frontend source has not yet been recovered. Until the current homepage, admin entry point, route configuration, assets, and deployment settings are checked into a verified repository, **do not connect this legacy repository to the existing Vercel production projects or deploy from it**.

### P0 — confirm the intended live product

The current database contains no published seasons, episodes, cast members, approved stories, or active sponsors. The site can be technically deployed while still being operationally empty. Programme content, video delivery rights, participant permissions, and moderation ownership must be supplied and verified before launch promotion.

### P1 — implement the requested bilingual platform experience

The recovery branch now contains a separate XORA preview at `/platform/` with first-entry Arabic/English selection, RTL/LTR switching, Supabase Auth sign-up/sign-in, email password recovery, profile editing and saved locale preference. Two owner-scoped database migrations add `user_profiles` and service-managed `content_translations`; the public profile table is accessible only to its owner, and translation rows are accessible only through the service-role Edge Function. A private admin translation console is also in source control.

These capabilities are **not yet deployed to the existing production frontend or production Edge Function**. Supabase email provider/SMTP sender, site URL and redirect allow-list have not been verified with a real mailbox. Embedded translation controls in the existing admin content forms and real-browser E2E tests remain outstanding. Do not simulate public registration with the administrator account table.

### P1 — complete privacy operations

The privacy endpoint records a request and the administrator action updates its review status. The XORA privacy page now includes a bilingual request form for access, correction, deletion or consent withdrawal. A completed status alone does not prove that a request has actually been fulfilled; identity verification, actual data operations and a retention/deletion policy remain manual release gates.

### P1 — automate release validation

The recovery branch replaces the placeholder test script with seven Node unit tests and a Vite multi-page build. GitHub Actions has passed those tests/build and Deno type-check of the recovered Edge Function. These checks do not replace real-browser end-to-end testing.

Recommended smoke tests before a production release:
1. Public home content loads without exposing drafts or private submissions.
2. Application and story submissions validate consent and rate limits and arrive as pending review.
3. Poll voting rejects duplicate votes and never exposes results when results are disabled.
4. Administrator login, forced password change, session expiry, logout, and dashboard permissions work.
5. Media uploads enforce file size/type limits and use the intended bucket.
6. Sponsor impressions/clicks and analytics events are recorded without leaking private data.
7. Privacy requests are reviewed and actually fulfilled through a controlled process.
8. Arabic pages render RTL correctly; English pages render LTR; language preference persists after sign-in.

## 4. Security observations to retain

- Keep the Supabase service-role key exclusively in Edge Function secrets.
- Keep administrator tokens hashed in the database and only in session-scoped client storage.
- Retain rate limiting and input validation on public write endpoints.
- Keep RLS enabled and grants minimal.
- Keep the media bucket limited to programme imagery; do not upload private participant documents to a public bucket.
- Review origin/CORS policy and abuse controls as the real public domains and preview strategy are finalized.
- Use least-privilege admin roles if the control room grows beyond a single trusted operator.

## 5. Current release decision

**Infrastructure:** Supabase is healthy and the latest observed `back-to-x-live` deployment is READY on the production target.  
**Backend security review:** the inspected table grants and SECURITY DEFINER execute privileges are appropriately restricted; no production change was needed for those items.  
**Source control:** the recovered API and new XORA preview are version-controlled on a draft PR; the two separately deployed Vercel frontends remain incompletely reconciled with Git, and Cloudflare Pages reports a separate build failure that still needs investigation.  
**Product completeness:** the XORA and translation preview builds pass, but production Auth email delivery, the Supabase Edge Function update, embedded CMS translation controls, legal notices, real programme content and E2E tests remain outstanding. Not ready for final public launch.

No production promotion or deployment should be attempted from the old `siteforge` root until the frontend source has been recovered and the release pipeline has passed tests.
