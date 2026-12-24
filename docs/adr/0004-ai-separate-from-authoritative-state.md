# ADR 0004: Any AI layer is advisory and separate from authoritative state

Status: accepted (no AI component is implemented yet)

## Decision

A future AI component (coaching, debrief narration, scenario authoring help) must:

- read only participant views or debrief data the reader is already allowed to see;
- return suggestions only. It never writes engine state and never generates scenario truths at run time;
- be labelled as AI output in the interface, and be switchable off per organisation.

## Consequences

- Assessment remains rule-based and explainable. Suggested scores require instructor review before summative use.
- The integration register lists AI as "not started".
