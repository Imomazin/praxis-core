# Testing register

| Suite | Command | Last result |
| --- | --- | --- |
| Engine: kernel, CORE, PI, persistence/replay | `npm run test:engine` | 103 passed |
| Platform against Postgres: auth, tenancy, cohorts, runs, idempotency, concurrency, audit, export, preview rules | `npm run test:api` | 10 passed |
| Type check | `npm run typecheck` | Clean |
| Production build | `npm run build` | Succeeds |
| Browser journeys with axe (WCAG 2.0, 2.1 and 2.2 A/AA rules) | `npm run e2e` | 4 of 4 journeys passed; 18 page states scanned with 0 violations; 0 console errors. See `docs/evidence/e2e-report.json` |

## What the browser journeys cover

1. **Public pages.** Every page loads; every internal link on the homepage resolves; the header never clips its navigation from 768 to 1920 px; there is no horizontal overflow at 390 px; the homepage engine preview runs.
2. **CORE demonstration.** Write reasoning, run a preview, commit all 8 quarters, open every debrief tab, run a counterfactual with a changed price, and find the register entry.
3. **PI demonstration.** Test an assumption, run schedule risk, investigate a signal, file an amber report, play to the end and open the debrief.
4. **Cohort journey.** Steps:
   - The facilitator registers and creates a workspace, a cohort and a PI assignment.
   - The participant registers, joins with the code, starts the assignment and commits a period.
   - After a reload, the state is still there.
   - The facilitator sees the run, injects a cyber alert, exports the CSV and opens the instructor lens.
   - The participant cannot open the facilitator page (404).
   - The injected event fires in the participant's next period.

5. **Shared-market journey** (`tests/e2e/market-journey.mjs`). Steps:
   - A facilitator creates two teams and a shared-market capstone assignment.
   - Two participants start runs.
   - One commits and sees the waiting state; the other commits, and the round clears for both without a reload.
   - In quarter 2, the facilitator closes the round for the team that has not committed.
   - Checks: axe on four views, no hidden or rival data in pages, no console errors.

6. **Executive roles journey** (`tests/e2e/roles-journey.mjs`). Steps:
   - A facilitator assigns a chief executive and a finance director to a capstone team.
   - The finance director sees the Boardroom and Commercial areas as read only, has no commit button and sets a dividend.
   - The chief executive sees the dividend arrive without a reload and commits.
   - The finance director's page then shows the results.
   - Checks: axe on four views, no console errors.

7. **Marking journey** (`tests/e2e/marking-journey.mjs`). Steps:
   - A facilitator sets a PI assignment, and a participant plays it to the end.
   - Before release, the participant's debrief shows no mark.
   - The facilitator records a first mark and an agreed mark with feedback on the marking page, then releases.
   - The participant's debrief shows the mark and feedback, and not the internal note.
   - Checks: axe on three views, no console errors.

## Not yet measured

- Core Web Vitals (LCP, INP, CLS) on real hosting.
- Screen-reader walkthroughs with NVDA or VoiceOver. Automated axe scans do not replace these.
- Load testing.
