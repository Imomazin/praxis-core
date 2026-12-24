# Architecture

## Layers

```
src/engine/      Pure TypeScript simulation. No I/O, no clock, no Math.random.
  kernel/        Seeded RNG streams (sfc32), event DSL, double-entry ledger, maths
  core/          PRAXIS CORE model, scenarios, attribution, luck analysis
  pi/            PRAXIS PI model (CPM, EVM, signals, threats, governance), scenario
  assessment.ts  Rubric scoring and the process/outcome quadrant
  views.ts       Participant views (hidden truths removed) and public configs
  debrief.ts     Debrief assembly shared by the server and demonstrations
  registry.ts    Scenario registry: lab, versions, defaults
src/server/      Server-only: Postgres access, auth, tenancy, runs, cohorts, audit
src/app/         Next.js App Router pages and /api route handlers
src/workspace/   Participant workspaces (CORE, PI) behind a data adapter
src/debrief/     Debrief UI and the facilitator instructor lens
src/demo/        Demonstration mode: the same workspaces with an in-browser adapter
db/migrations/   Versioned SQL, applied by scripts/migrate.mjs
```

## Authoritative state

- The engine is a pure function: `step(config, state, decisions, opts) → state`. The engine sanitises decisions itself, so out-of-range input cannot corrupt state.
- Each run stores its scenario version, seed, difficulty and engine version. Every committed period writes:
  - the decision set (with an idempotency key and request hash);
  - an immutable snapshot with a SHA-256 hash.
- **Replay:** `/api/runs/:id/verify` re-runs the whole history from the seed and compares hashes.
- **Concurrency:** writes use optimistic concurrency (`row_version`). A second tab or team member gets a 409 response and reloads instead of overwriting.
- **Hidden state:** participants never receive hidden state during play. Views strip true progress, latent threats, competitor intentions and the scenario's hidden parameters. The full state is revealed only in the debrief, after the run ends. Counterfactual branches are also refused while a run is active.
- **AI:** no AI component exists yet. When one is added, it must read views and write suggestions only, never state (see ADR 0004).

## Tenancy and roles

Organisations own cohorts, assignments, runs and audit rows. Every query in `src/server` is scoped through the actor's memberships:

- Facilitators see their organisation's cohorts and the instructor lens.
- Participants see only their own runs and their team's runs.
- Pages outside the actor's scope return 404 rather than 403, so their existence is not disclosed.

## Demonstration mode

Demonstrations run the same engine in the browser. State is kept in `sessionStorage`, and the page labels it as not saved. This is acceptable only because a demonstration has no assessed or critical state. Saved runs always live in Postgres.

One consequence is that scenario configs are in the client bundle. See [security register](registers/security.md) item S-07.

## Performance

The engine benchmark is in `docs/evidence/engine-benchmark.txt`:

- A CORE period steps in under 6 ms.
- A 120-world preview takes about 20–35 ms.

Charts are hand-built SVG with no charting dependency. The homepage engine preview is loaded lazily (`ssr: false`), and lab videos load only when the user's motion preferences allow.
