# Back to X — Supabase backend

This directory contains a recovered copy of the currently deployed Back to X Edge Function.

## Current deployed backend

- Project ref: `zdwawtqhmfbijgmacayq`
- Function: `back-to-x-api`
- Deployed version at recovery: `25`
- Function authentication: Supabase JWT verification is disabled because the function implements its own administrator session-token verification. Public form and content actions are intentionally handled by the function.
- Runtime secrets are read from Supabase Edge Function secrets. **Never commit service-role keys, admin passwords, session tokens, or production secrets.**

## Deployment discipline

1. Review the function diff and run the repository's backend checks.
2. Confirm the target Supabase project ref is `zdwawtqhmfbijgmacayq`.
3. Confirm all required runtime secrets already exist in the target project.
4. Deploy only after the production frontend/API contract has been verified.
5. Smoke-test public read, application/story submission, voting, administrator login, password-change enforcement, dashboard access, and logout.

The Vercel frontend currently does not have a verified Git source mapping to this repository. Do not assume that deploying this Supabase function also deploys or updates the website.
