# ADR 0005: Difficulty changes mechanics, not only parameters

Status: accepted

## Decision

Each difficulty profile (foundation, intermediate, advanced, executive) sets:

- volatility, competitor reactivity, lag multipliers and information lag;
- estimate noise and whether advanced events occur;
- guidance level;
- the attention budget (8, 6, 5 or 4 points in PI);
- threat growth;
- whether decision previews are allowed. At executive they are not.

Rules are enforced on the server as well as in the interface. For example, the preview endpoint returns 403 at executive.

## Consequences

The method page renders the difficulty table directly from the engine profiles, so the documentation cannot drift from the code.
