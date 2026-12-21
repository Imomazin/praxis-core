# Implementation register

"Built" means implemented and covered by automated tests or the browser journeys. Nothing is listed as built on the strength of a mock-up.

| Capability | Status | Evidence |
| --- | --- | --- |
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
| Accounts, sessions, login throttling | Built | API tests |
| Organisations, cohorts, join codes, assignments, teams | Built | API tests; cohort journey |
| Instructor command centre, instructor lens, event injection | Built | Cohort journey |
| CSV export (formula-injection safe) | Built | API test; cohort journey |
| Audit log of consequential actions | Built | API test |
| Demonstration mode | Built | Demonstration journeys |
| Team role-restricted editing (a member edits only their role's sections) | Not built | Teams share one run; any member can edit |
| Research mode and export with consent | Not built | `research_consents` table only |
| Password reset, account deletion, email | Not built | |
| SSO, LTI, billing, analytics, AI | Not started | Integration register |
| OPERATIONS laboratory | Partial (formative practice) | Three playable contexts; independent engine, deterministic replay, 64-world paired policy comparison, export and UI; `tests/engine/operations.test.ts`. Institutional integration not built. |
| STRATEGY, LEADERSHIP, STUDIO labs | Not started | Shown as "in development", with no actions |
| SIT / SII / SIA constructs | Not started | Awaiting authorised specifications from Dr Imo J. Enang |
