# ADR 0007: Server-only lab registry, and the capstone as a wrapper around one CORE world

Status: accepted (2026-12-21)

## Context
The registry branched between CORE and PI with ternaries; any unknown lab fell through to PI. The capstone needs hidden state (true project cost, duration, progress and reporting bias, plus rumour findings), and the mandate requires that assessed hidden information never reach client bundles, page payloads or API responses. Before this change, client components imported the registry, so every scenario config was bundled.

## Decision
1. `src/engine/registry.ts` imports `server-only` and holds `LAB_ENGINES: Record<SessionLab, LabEngine>`. Exhaustive `switch` + `assertNever` replace ternaries; `engineFor` throws on an unknown lab.
2. Client code uses `src/engine/demo-registry.ts` (CORE and PI demonstrations only) and `src/engine/labs.ts` (labels, dependency-free). `src/server/catalogue.ts` (server-only) adds server-only labs to the catalogue.
3. `npm run check:bundle` scans `.next/static` for capstone markers after each build.
4. The capstone is not a new market model. It **wraps one CORE enterprise state** and drives it through a single `programmes` hook: initiative spend posts once through the CORE ledger (capital to assets under construction, the rest to a named expense account), and completed initiatives apply bounded effects to CORE state. The ledger, statements and reconciliation checks therefore stay authoritative and single-sourced.
5. Participants never receive the seed (the engine is deterministic, so the seed would let a participant recover hidden truths) or facilitator notes.

## Consequences
- Adding a lab is a compile-time-checked change in one record.
- Capstone runs require an account; there is no browser demonstration.
- Multiplayer will need a market-clearing step across several CORE enterprise states. The wrapper keeps that possible, because the capstone layer does not own demand.
