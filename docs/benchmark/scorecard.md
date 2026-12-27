# Product acceptance scorecard

**Rules** (directive §16):
- Scores are awarded only for capability shown by a test, a browser journey or a staging verification. Plans, appearance and assertions score nothing.
- A dimension reaches 100% only when its acceptance criteria are fully met. Those criteria are the S1 and S2 rows of `gap-register.md` that map to the dimension.
- Integrity gates are reported separately and are never averaged away.

**Assessed:** 23 December 2026, branch `claude/charming-bohr-w9cb67`, after the finance, board-examination, rubric, contribution-portfolio and marks-export increments. (Correction: earlier totals of 48.5% and 50.0% were arithmetic errors; the rows gave 48.25% and 49.75%.)

## Integrity gates (pass or fail; any fail blocks release whatever the score)

| Gate | Status | Evidence |
| --- | --- | --- |
| Financial integrity: statements reconcile in every period | **Pass** | `tests/engine/finance.test.ts`: 320 random-decision runs across 4 scenarios and 3 difficulties, with every identity checked every period. Golden replay hashes are unchanged. |
| Assessment integrity: no mark before release, blind second marking, immutable marks | **Pass** | API test "assessment and moderation"; `tests/e2e/marking-journey.mjs`; PR 9 release contract (passed locally 23 Dec) |
| Hidden-state confidentiality | **Pass** | Client bundle check (33 files, 9 markers); journey leak checks (capstone 0, market 0) |
| Security: tenant isolation and authorisation | **Pass (partial scope)** | API tests and release contract cross-cohort checks. CSP is still open (G-23), and there has been no independent security test. |
| Accessibility: WCAG 2.2 AA | **Automated pass only** | axe 0 serious violations on all journeys. Manual screen-reader journeys have not been executed (G-25). |

## Weighted dimensions

| Dimension | Weight | Score | Basis |
| --- | --- | --- | --- |
| Simulation engine realism | 20% | 57% | **Demonstrated:** seeded deterministic engines with logit demand, competitor archetypes, suppliers, workforce delays, events, difficulty that changes mechanics, Monte Carlo previews, replay. Debt tranches with maturities and refinancing (G-05, one scenario so far). **Missing:** international mechanics (G-06), maturities in the other scenarios, bot teams (G-14), customer cohorts (G-07). |
| Cross-functional business depth | 15% | 55% | **Demonstrated:** a double-entry ledger with three statements; ROIC, economic profit, covenants and variance (new); commercial, operations, supply, people and innovation decisions; a project portfolio in the capstone; a quarterly board budget with reconciled variance (G-05). **Missing:** FX and tax, sector-specific scenarios (G-13). |
| Academic assessment and assurance of learning | 15% | 65% | **Demonstrated:** suggested rubric scores kept separate from marks; first, blind second and agreed marks with rationale; administrator release; an individual board examination built from each participant's own accounts (G-08); configurable rubrics with weighted criteria mapped to learning outcomes, server-computed marks and attainment per outcome (G-09); a contribution record per team member, frozen individual reflections and optional individual marks within teams (G-10). **Missing:** shared rubric library; second marking of individual marks; validation with a real module team. |
| Gameplay, visual quality and interaction | 15% | 45% | **Demonstrated:** a command centre with six rooms, an outcome reveal, an enterprise schematic, data-driven charts with table views, mobile and light/dark themes. **Missing:** factory, supply-network and market-map visuals (G-18). |
| Competitive and collaborative simulation | 10% | 55% | **Demonstrated:** a shared market with order-independent clearing, five executive roles with server-enforced rights, facilitator round close. **Missing:** bot teams, approvals and negotiation, cross-institution competition. |
| Lecturer experience | 10% | 45% | **Demonstrated:** cohorts, join codes, teams, roles, assignments, event injection, live monitor, CSV export, marking. **Missing:** full teaching materials (G-17), intervention alerts (G-21), scenario builder (G-12). |
| Strategic intelligence and debriefing | 10% | 55% | **Demonstrated:** decision register, previews, counterfactual branches, luck analysis, intelligence inbox with reliability grades, debriefs. **Missing:** expected-versus-realised Studio (G-19), causal pathway graph (G-20), AI coach (G-11). |
| Institutional readiness | 5% | 35% | **Demonstrated:** production deployed with readiness gating, migrations ledger, audit log, staff appointment; a per-person released-marks CSV for student record systems (G-22; email is the only identifier, as Praxis holds no student numbers). **Missing:** LTI (G-16), SSO, password reset (G-24), load test (G-25). |
| **Weighted total** | 100% | **53.4%** | Not a release score. Integrity gates above are reported separately. |

**Comparison with competitors.** No numerical score is given to any competitor, because none was observed hands-on. The benchmark report records documented capabilities only.
