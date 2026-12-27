# Release readiness, 22 December 2026

The custom domain was observed serving the older lab expansion branch, not the later capstone preview. Both the custom domain and latest inspected preview reported `database: not-configured` at `/api/health`. Vercel has a production-only DATABASE_URL and no SESSION_SECRET configured. This is a deployment problem, not a reason to revert to the legacy generic four-lever engine.

This patch adds an explicit release gate at /api/ready, verifies the named migrations and production session-secret configuration, gates account creation and run creation before writes, distinguishes live/readiness on public pages and corrects outdated feature claims (shared-market capstone, executive roles, moderated marking and institutional Operations). Formative demonstrations remain usable when institutional features are unavailable.

Deployment procedure: identify the dedicated praxis-core Vercel project and its Neon project; inspect and back up the target database; migrate an isolated staging branch first using scripts/migrate.mjs and compare checksums; provision independent staging credentials and a random session secret as encrypted server-only settings; rebuild and verify /api/ready returns 200; test a full saved capstone, two-team market, role restrictions, marking and Operations saved run. Do not promote a preview just because Vercel reports READY. Require authorisation before a production migration or public exposure. Do not modify Lumina or point Praxis at any Lumina database. Reconcile the custom domain and Git production branch only after staging verification.

No schema or deployment configuration was changed by this source patch. The readiness manifest must be updated whenever a new migration is added; its test enforces that rule.
