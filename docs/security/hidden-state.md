# Hidden-state protection (capstone)

| Channel | Control | Evidence |
| --- | --- | --- |
| Client bundles | Capstone engine and scenario data are reachable only from `server-only` modules | `npm run check:bundle` (7 markers, 31 files, clean on 2026-12-21) |
| Page payloads and API responses | `capstoneParticipantView` strips true cost, true quarters, true progress, reporting bias and rumour findings; `capstonePublicConfig` drops uncertainties and numeric fit | `tests/engine/capstone.test.ts` (no leaks); `tests/api/platform.test.ts` (no hidden keys in the view or config) |
| Seed | Withheld from capstone participants while the run is active (deterministic replay would reveal the truth) | API test: `seed === null` and no `"seed"` in the view |
| Facilitator notes | Stripped for non-facilitators in `getRun` and `/api/scenarios` | API test |
| Browser | The capstone journey searches the rendered DOM for hidden keys in every room | `tests/e2e/capstone-journey.mjs`: 0 leaks |
| Post-run | The debrief reveals the truth only after completion | Debrief journey |

Not yet covered: source maps are not shipped in production builds, but no check asserts this. CORE and PI demonstrations still ship their configs (S-07).
