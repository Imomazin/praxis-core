# Security register

| ID | Control or risk | Status |
| --- | --- | --- |
| S-01 | Passwords hashed with bcrypt; minimum length 10 | In place |
| S-02 | Session tokens are random 32-byte values, stored hashed; cookies are httpOnly, SameSite=Lax, and Secure in production | In place |
| S-03 | Failed-login throttling per normalised email (`auth_attempts`) | In place |
| S-04 | Tenant scoping on every server query; out-of-scope pages return 404 | In place, with an API test and a journey check |
| S-05 | Hidden simulation truths withheld from participants during play; counterfactuals refused until a run ends | In place |
| S-06 | Idempotency keys and optimistic concurrency on decision writes | In place |
| S-07 | Demonstration mode ships scenario configs, including fixed hidden parameters, in the client bundle | Accepted risk for formative use. Mitigation before high-stakes use: assessed scenario versions not exposed to demonstrations, or seeded hidden-parameter variation per assignment |
| S-11 | Capstone hidden state (true project cost, duration, progress, reporting bias, rumour findings) must never reach a participant | In place: participant view and public config strip it; capstone scenario data and engine are excluded from client bundles (server-only registry and catalogue, `check:bundle`); seed and facilitator notes withheld from participants during play (API and browser tests) |
| S-12 | Facilitator notes were returned to participants in run payloads and the public scenario API | Fixed: stripped for non-facilitators in `getRun` and `/api/scenarios` |
| S-08 | CSV export neutralises spreadsheet formulas in text cells; numbers stay numeric | In place (API test) |
| S-09 | Security headers: nosniff, frame-options, referrer-policy, permissions-policy, COOP | In place |
| S-10 | No Content-Security-Policy yet | Open |
| S-11 | No secrets in the repository; `.env*` ignored; a secret scan is run before each commit | In place |
| S-12 | Audit log of institution, cohort, assignment, join, run, injection, submission and export actions | In place |
| S-13 | No password reset or account deletion (data-subject requests are handled manually) | Open |
| S-14 | No rate limiting on registration or API writes beyond login throttling | Open |
