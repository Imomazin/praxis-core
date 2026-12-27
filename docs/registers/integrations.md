# Integration register

Statuses are factual as of this release. The `/status` page reports the database status live.

| Integration | Status | Notes |
| --- | --- | --- |
| PostgreSQL (Neon) | Implemented | The app needs `DATABASE_URL`. Migrations 0001–0002 were applied to a Neon **preview** branch only. Production (`main`) has not been migrated and needs approval |
| PostgreSQL (local) | Implemented | `scripts/local-postgres.sh` for development and tests |
| Vercel hosting | Unverified | `vercel.json` targets Next.js. The repository appears linked to two Vercel projects, one named `lumina-simulation-core`. Ownership and the target project must be confirmed before deployment. Deployed URLs were not reachable from the build environment |
| Supabase project "praxis-core" | Unverified, not used | Availability and configuration could not be checked from this environment. The legacy Supabase client remains in `legacy/` only |
| Custom domains (praxis.ambidexters.com) | Unverified | No DNS changes made |
| Email (verification, reset) | Not started | |
| SSO (SAML/OIDC) | Not started | |
| LTI 1.3 (Moodle, Canvas, Blackboard) | Not started | |
| Billing | Not started | Test accounts only, once approved |
| Product analytics | Not started | No tracking scripts are loaded |
| AI assistance | Not started | ADR 0004 |
