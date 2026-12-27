# Implementation register

"Built" means implemented and covered by automated tests or the browser journeys. Nothing is listed as built on the strength of a mock-up.

| Capability | Status | Evidence |
| --- | --- | --- |
| CAPSTONE engine: board, posture, initiatives as projects, intelligence inbox, 12-week campaign over one CORE enterprise | Browser verified (local production build); not deployed | `tests/engine/capstone.test.ts` (20 tests incl. ledger, AUC, replay, leakage, calibration), `tests/api/platform.test.ts` (capstone persistence), `tests/e2e/capstone-journey.mjs`, `docs/evidence/capstone/` |
| CAPSTONE scenario: Kestrel (eight quarters, seven initiatives, three postures) | Browser verified; not deployed | `docs/scenarios/capstone-kestrel.md` |
| Executive command centre and capstone debrief (PRAXIS COMMAND identity) | Browser verified; not deployed | Capstone journey: 10/10 steps, axe 0 violations, 390px no overflow |
| Exhaustive typed lab registry (`LAB_ENGINES`, `assertNever`, server-only) | Unit and integration tested | `src/engine/registry.ts`; build fails if a client imports it |
| Client-bundle leak check for assessed hidden data | Implemented | `npm run check:bundle` after `next build` |
| Deterministic kernel (seeded streams, event DSL, double-entry ledger) | Built | `tests/engine/kernel.test.ts` |
| CORE engine: demand, competitors, operations, supply, people, innovation, finance | Built | `tests/engine/core.test.ts` (accounting identities every period) |
| CORE scenarios: Kestrel, Halden, Ledgerline, Adebayo | Built | Scenario inventory; all four run to completion in tests |
| PI engine: CPM, EVM, signals, assumption tests, threats, stakeholders, governance, benefits | Built (vertical slice) | `tests/engine/pi.test.ts` |
| PI scenarios: Northbridge Health and Estuary Gateway Logistics | Built | `tests/engine/pi.test.ts`, `tests/engine/estuary.test.ts`; Estuary adds infrastructure and investment-case uncertainty |
| Difficulty profiles that change mechanics | Built | ADR 0005; API test for preview withholding |
| Monte Carlo previews (CORE: 120 worlds; PI: 400 schedules) | Built | Browser journeys |
| Replay with hash verification | Built | `tests/engine/persistence.test.ts`, `/api/runs/:id/verify` |
| Counterfactual branches | Built | Engine tests; browser journey (CORE) |
| Attribution (CORE) and luck analysis | Built | Engine tests; debrief journey |
| Decision register (rationale, assumptions, alternatives, predictions, confidence) | Built | Browser journeys |
| Rubric assessment and process/outcome quadrant | Built (suggested scores only) | Engine tests |
| Marking, blind second marking, moderation and administrator release | Browser verified (local production build); not deployed; migration 0005 applied locally only | ADR 0010. API test (blind marking, different second marker, rationale above the threshold, immutable rows, administrator-only release only when complete, nothing visible before release, internal notes never reach participants, no mark values in the audit log), `tests/e2e/marking-journey.mjs` (3/3) |
| Accounts, sessions, login throttling | Built | API tests |
| Organisations, cohorts, join codes, assignments, teams | Built | API tests; cohort journey |
| Instructor command centre, instructor lens, event injection | Built | Cohort journey |
| CSV export (formula-injection safe) | Built | API test; cohort journey |
| Audit log of consequential actions | Built | API test |
| Demonstration mode | Built | Demonstration journeys |
| Team role-restricted editing (a member edits only their role's sections) | Browser verified (local production build); not deployed | ADR 0009. CORE and CAPSTONE team runs: five executive roles; section-merged drafts; chief-executive-only commit; validated facilitator assignment. `tests/engine/roles.test.ts` (4), API test (forged sections ignored on save and commit, stale saves merge, 403 for non-chief-executive commit and role-less saves, one holder per role), `tests/e2e/roles-journey.mjs` (4/4) |
| Research mode and export with consent | Not built | `research_consents` table only |
| Password reset, account deletion, email | Not built | |
| SSO, LTI, billing, analytics, AI | Not started | Integration register |
| Capstone shared market (teams compete for one market; round locking; facilitator round close) | Browser verified (local production build); not deployed; migration 0004 applied to the Neon staging branch only (not production) | ADR 0008. `tests/engine/capstone-market.test.ts` (order independence, exact replay, agreement on economy and shares, price-war response, private initiative truths), `tests/engine/golden-replay.test.ts` (single-player hashes unchanged), API test (waiting, clearing, idempotency, facilitator close, tenancy, verify, debrief, branch, no rival data), `tests/e2e/market-journey.mjs` (6/6, 0 leaks) |
| Capstone decision previews (information set, one quarter) and board-level counterfactual branches | Browser verified (local production build); not deployed | `tests/engine/capstone-analysis.test.ts` (7, including hidden-state invariance), API test (no hidden keys in the preview response; branches refused while active), capstone journey steps 7 and 11 |
| PRAXIS COMMAND identity site-wide (dark default, briefing light, print) | Browser verified (local production build); not deployed | `tests/e2e/theme-check.mjs`: 15 pages × 2 themes × 5 widths, 0 overflow, 0 axe violations |
| OPERATIONS laboratory: formative and institutional | Browser verified (local production build); not deployed | Three contexts as saved, cohort-assignable runs with difficulty mechanics, instructor events, previews, open-loop branches, replay verification and a paired-world debrief. Evidence: `tests/engine/operations-lab.test.ts` (11), API cohort test, `tests/e2e/operations-journey.mjs` (7/7), `docs/scenarios/operations-institutional.md` |
| STRATEGY, LEADERSHIP, STUDIO labs | Not started | Shown as "in development", with no actions |
| SIT / SII / SIA constructs | Not started | Awaiting authorised specifications from Dr Imo J. Enang |
| Finance analytics: ROIC against the scenario's required return, economic-profit bridge, free cash flow, covenant and cash headroom, P&L variance and revenue price/volume bridge, NPV/IRR/payback business-case calculator (capstone Finance room) | Browser verified (local production build); not deployed | `tests/engine/finance.test.ts` (7: textbook NPV/IRR/payback, no or several IRRs, 320 random-decision runs with every identity checked and EP equal to the engine KPI), golden replay unchanged, `tests/e2e/capstone-journey.mjs` finance step (13/13), `docs/evidence/capstone/08b-finance-q2.jpg` |
| Individual board examination from each participant's own results (six computed questions, two written board-defence questions; keys server-side until release; immutable submissions) | Browser verified (local production build); migration 0006 applied to the Neon staging branch on 27 Dec 2026 (checksum verified); code not yet deployed to staging; not on production | ADR 0011. `tests/engine/exam.test.ts` (6: determinism, different papers per member, no key in questions, keys reproducible from exhibits, no trivial questions, number parsing), API test (team members' own papers, facilitators refused, answers validated, papers and submissions frozen by trigger, evidence on the marking sheet, nothing scored visible before release, review after release, audit without scores), `tests/e2e/exam-journey.mjs` (4/4), `docs/evidence/exam/` |
| Marking rubrics aligned with learning outcomes (weighted criteria, level bands, server-computed marks, attainment per outcome, released breakdown) | Browser verified (local production build); migration 0007 applied to the Neon staging branch on 27 Dec 2026 (checksum verified); code not yet deployed to staging; not on production | ADR 0012. `tests/engine/rubric.test.ts` (9), API test (administrator-only, locked at first mark, typed totals refused, every criterion required, immutable criterion scores, only agreed scores released, audit without values), `tests/e2e/rubric-journey.mjs` (4/4), `docs/evidence/rubric/` |
