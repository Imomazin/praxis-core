# ADR 0002: A pure, deterministic engine with named RNG streams

Status: accepted

## Decision

Engines are pure functions of (config, state, decisions, injected events):

- Randomness comes from named sfc32 streams seeded from the run seed, so adding a new random draw in one subsystem does not shift the others.
- There is no wall-clock or I/O access.
- Engines sanitise their own inputs.

## Consequences

- Runs replay exactly, and snapshots can be hash-verified.
- Previews, luck analysis and counterfactuals re-run the same code with other seeds or decisions. Monte Carlo is therefore the same model, not a separate approximation.
- Every engine change bumps `engineVersion`. Each run records the version it was played on.
