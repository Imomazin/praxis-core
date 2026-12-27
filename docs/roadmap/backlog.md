# Redevelopment backlog (ordered)

The status vocabulary follows mandate Part V3. Items are executed in this order unless a dependency forces otherwise.

| # | Item | Phase | Current state | Next action |
| --- | --- | --- | --- | --- |
| 1 | Public access to praxis.ambidexters.com | 0 | Blocked by a founder action: Vercel Deployment Protection redirects to SSO | Founder disables Vercel Authentication on the dedicated Praxis project (not lumina-simulation-core) |
| 2 | Staging database for the Praxis deployment | 0 | Done (PR 9): staging branch migrated to 0005 and verified end to end | — |
| 3 | Production migration | 0 | Done 23 Dec 2026 by the founder (PR 9): backup branch, 0001–0005, production serves `b39f835` | Promote later increments only with approval |
| 4 | Capstone vertical slice (Kestrel) | 2 | Browser verified locally | Deploy to staging and verify |
| 5 | Command identity across CORE, PI, Operations, teaching and scenario pages | 1 | Browser verified locally (theme check) | Redesign the CORE and PI workspaces as command-centre rooms |
| 6 | Operations into the institutional registry | 4 | Browser verified locally (no migration needed: the DB check already allowed `operations`) | Deploy to staging; then multi-site networks (E5) |
| 7 | Capstone previews and counterfactuals (server-side, hidden-state safe) | 2 | Browser verified locally | Deploy to staging; later a capstone luck analysis |
| 8 | Shared market clearing for capstone teams | 3 | Browser verified locally; migration 0004 applied to the staging branch (not production) | Verify on the staging deployment once item 2 is done; then executive roles (item 9) |
| 9 | Executive roles with server-enforced decision rights | 3 | Browser verified locally (no migration needed) | Deploy to staging and verify; then assessment and moderation (item 10) |
| 10 | Assessment and moderation workflow | 3 | Deployed to production (PR 9) with staff appointment | Released marks in the CSV export (G-22) |
| 11 | Instructor-editable campaign weeks and resources | 3 | Not started | Versioned campaign config in the DB |
| 12 | Password reset, email verification, account deletion | 0/3 | Not started | Needs an approved email provider |
| 13 | Content-Security-Policy; rate limits on remaining endpoints | 0 | Open (S-10) | Nonce-based CSP |
| 14 | Strategy, Leadership, Finance, Marketing and other labs | 4 | Not started | After items 8–10 |
| 15 | Studio, LTI 1.3, AI advisory, research mode | 5–6 | Not started | Needs credentials and authorised environments |
| 16 | Dr Enang's constructs (Strategic D.N.A., SIT, SII, SIA, Authentic Intelligence) | — | Waiting for authorised specifications | Founder supplies the specifications; nothing has been invented |


From 23 December 2026 the master transformation directive governs ordering; its prioritised gap register is `docs/benchmark/gap-register.md` and the weighted scorecard is `docs/benchmark/scorecard.md`.
