# PRAXIS Operations: continuation handover

Baseline: Claude's open PR #7, commit 734e7538befb8c1128deb0fd8a1c4888cae9772f. This work deliberately adds to that branch without altering CORE or PI mechanics, database migrations or production deployments. Also adds a second PI scenario and corrects a shared chart axis-bound defect.

## Delivered vertical slice

- `src/engine/operations/model.ts`: pure, versioned, seeded weekly supply/production/demand model with three fictional parameterisations. Standard orders travel primary/secondary lanes with distinct lead times, prices and disruption probabilities. Express orders use a third lane. Arrivals can slip repeatedly, without losing units. Equipment condition carries forward; maintenance, overtime, quality control and stochastic faults constrain the output. Old backlog is served before new demand; outstanding units may cancel. Outlays and modelled freight/assembly carbon reconcile from individual transactions.
- `/labs/operations`: browser-only formative workspace opens each scenario via its own link. Participants control seven decisions, commit weeks, inspect changing network states and inbound commitments, examine costs and time-series history, export a complete JSON decision record and complete a debrief.
- Historical replay changes one week's decisions, preserves previous history, reuses named random streams and re-applies subsequent decisions. The original is untouched.
- Fixed-policy comparison evaluates the participant's current decision versus the default in 64 paired full-run random worlds; reports P10/P90 and mean paired deltas, not empirical estimates or a guarantee of better decisions.
- `tests/engine/operations.test.ts`: ten tests, including 90 full trajectories and weekly mass-balance checks for components, shipments, finished inventory, customer demand, cancellation, cost and bounded condition. Named-stream pairing, input sanitisation and immutability are covered.
- `tests/e2e/operations-journey.mjs`: repeatable browser test for three complete scenarios, branch, stress test, JSON export, axe and mobile overflow. Run against a local server with Playwright and Chromium available.

## Added PI scenario

`pi-estuary` is an assignable registered PI scenario with 15 governance periods, 11 activities, four constrained resource pools, four material threats, five testable assumptions, seven stakeholders, two change requests and two instructor events. The technical dependencies and commercial benefits case differ from Northbridge. Reuses the existing PI model and rubric; all parameters are illustrative. Tests cover reference integrity, baseline reconciliation, replay across ten seeds, assumption testing and hidden-truth redaction.

## Decisions and boundaries

This is a deliberately separate practice vertical slice. It does not change the `LabKey` union or server scenario version registry, so it cannot be assigned to classes, saved to the database or used for summative assessment yet. This protects the tested CORE/PI contracts. The home page, library, footer and status page identify Operations as formative practice. There is no claim of deployment or integration.

The common simulation kernel's named random streams and mathematical functions are reused. The operating model measures immediate fill rate against new demand, not eventual fulfilment; backlog is aggregate rather than order-age tracked and cancellations are stochastic. Outlays include procurement commitments and shortage penalties, not accounting earnings. Carbon numbers are simulated and not validated inventory or lifecycle estimates. The three scenario parameter sets share the single-product assembly mechanism; shelf life and actual perishable inventory are not simulated. They must not be marketed as separate validated industry models.

Existing owner-supplied industrial ambient video and poster (asset register; licence to be confirmed) are reused. Motion is controlled by the prior LabHero component and respects reduced-motion preference. All new visualisation data are computed from the engine.

## Next Claude Code increments

1. Read this handover and the test evidence before changing anything. Start from this branch after reviewing the stacked PR; do not restart from main while PR #7 is open. Check CI and preserve both sets of changes. Resolve the distinct Praxis deployment project before merging: the repository's association with `lumina-simulation-core` remains a production deployment hazard. No production database migration has been performed.
2. Promote Operations from practice to institutional mode. Extend the registry using an exhaustive discriminated union (rather than letting an unknown key fall through to PI), add Operations-specific public config/participant view, server schemas, versioned metadata/rubric, persisted engine snapshots, idempotent round submissions, replay verification, instructor assignment/monitoring and an appropriate debrief adapter. Include role restrictions and tenant-isolation tests. Never trust client-supplied state. Existing CORE and PI fixtures must remain unchanged.
3. Deepen Operations: add order-age cohorts for backlogs; multi-stage capacity with queueing and multiple products/BOMs; correlated supplier failures; perishable FIFO lots and expiry; inventory position / reorder policy; supplier capacity and allocation; cost accounting bridge; emissions scope and source provenance; actual scenario authoring; paired multi-period policy experiments with adaptive policies; calibrated benchmark cases. Separate model versions when semantics change. Extend invariants to lot/batch conservation and terminal inventory/commitment accounting. Keep the three existing scenarios replayable.
4. Build STRATEGY and LEADERSHIP as independent computational models, then STUDIO as a versioned scenario-authoring workflow. Avoid a cosmetic reskin of CORE and Operations. Preserve PI's distinct evidence, signal, assumption, stakeholder and governance architecture. Build on the Estuary infrastructure PI case; extend to further distinct contexts and validate with pilot learners.
5. Implement a curated, sourced framework library; institutional RBAC and authorisation; testing of instructor moderation and grade export; LTI and SSO only with authorised credentials. AI advisory services must be separated from simulation state. Implement privacy and appropriate consent before research data collection. No external credentials in public files.

## Release gates

Before any production release, verify the intended Vercel project and custom domain, separate it from Lumina, run the full engine/API/browser suites, independently assess accessibility, measure real hosting performance and verify production database backups/migration plans. Preview or branch-only work is not production.
