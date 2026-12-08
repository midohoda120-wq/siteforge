# Back to X / XORA — deployment routing audit

**Updated:** 8 December 2026 (Africa/Cairo)  
**Branch:** \`codex/back-to-x-source-recovery-20261208\`  
**Current source commit:** \`81c55dea079b595e14a93d962a11d80bcbfd91dd\`

## Verified hosting paths

| Service/project | Git relationship | Current status | Release boundary |
|---|---|---|---|
| Vercel \`back_to_x\` | Connected to \`midohoda120-wq/siteforge\`; branch previews are generated | Current branch preview READY; existing production deployment is still the older \`main\` release | Preview only; no production promotion |
| Vercel \`back-to-x-live\` | No Git source mapping verified | Existing manually deployed production deployment remains READY | Not changed |
| Vercel \`back-to-x-immersive\` | No Git source mapping verified | Existing manually deployed project; its latest deployment is separate from the \`back_to_x\` preview | Not changed |
| Cloudflare Pages \`backtoex\` | GitHub integration reports a deployment attempt for the source-recovery branch | Cloudflare bot reported **Build failed** for latest commit \`81c55de\` | Logs require inspection in the Cloudflare dashboard; no Cloudflare management connector is available in this session |

## Current preview

The new XORA platform is built as a separate route at:

\`https://backtox-git-codex-back-to-x-source-recovery-20261208-back-to-x.vercel.app/platform/\`

The Vercel deployment is READY and its target is \`preview\`, not \`production\`. The route is marked \`noindex,nofollow\`. Vercel project SSO protection may require the team account to access preview deployments.

The latest Vercel Git preview for commit `affb002c71eb954f96993d0881daf26c3ddd3cc0` is READY. GitHub Actions passed seven unit tests, the multi-page Vite build, and Deno type-check for the recovered Edge Function including the new translation route.

## Cloudflare Pages warning

GitHub PR #2 received a Cloudflare Pages bot comment reporting that Pages project \`backtoex\` failed to build the latest commit \`81c55de\`. The authenticated build log is available at [Cloudflare deployment logs](https://dash.cloudflare.com/?to=/8a5a8fc3680a39e87e96e713f2baab1e/pages/view/backtoex/004f46ee-3325-4602-a827-653cff08687e), but could not be opened through the connected tools.

The Vercel preview build and GitHub Actions are green; that does not establish that the separate Cloudflare Pages pipeline is healthy. Do not assume the Cloudflare integration has been disabled or that its build failure is harmless. Inspect the Cloudflare build log and decide whether this legacy project should remain connected, be reconfigured, or be retired before merge.

## Supabase production boundary

- Supabase project \`zdwawtqhmfbijgmacayq\` is healthy.
- The currently deployed production Edge Function remains version 25.
- The recovered source contains type fixes, sponsor-impression rate limiting, and the bilingual translation read/write path. It has passed Deno type-check, but that source has **not** been deployed to the production function.
- The owner-scoped \`user_profiles\` migration has been applied to the Supabase database. It adds the account profile table and auth-user trigger; it does not modify the programme content tables or administrator credentials.

## Current release decision

Keep PR #2 in draft. Do not merge, promote a Vercel production deployment, or deploy the amended Edge Function until:
1. The Cloudflare Pages failure is explained and the intended hosting route is agreed.
2. The live and immersive frontend source is reconciled with the source-controlled frontend.
3. Supabase email delivery, sender, site URL and redirect allow-list are verified with a real test mailbox.
4. Privacy/terms legal details are finalized.
5. Arabic/English translation management is available in a separate private admin console; embedded translation fields in the existing content forms remain to be completed. The public preview also now renders published cast and sponsor placements and includes a privacy-request form.
6. Real-browser smoke tests are completed for account, recovery, voting, story/application submission, moderation, admin access, privacy flow, and mobile RTL/LTR.

No existing production domain was promoted by this work.
