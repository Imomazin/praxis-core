# Hidden-state protection (capstone)

| Channel | Control | Evidence |
| --- | --- | --- |
| Client bundles | Capstone engine and scenario data are reachable only from `server-only` modules | `npm run check:bundle` (7 markers, 31 files, clean on 2026-12-21) |
| Page payloads and API responses | `capstoneParticipantView` strips true cost, true quarters, true progress, reporting bias and rumour findings; `capstonePublicConfig` drops uncertainties and numeric fit | `tests/engine/capstone.test.ts` (no leaks); `tests/api/platform.test.ts` (no hidden keys in the view or config) |
| Seed | Withheld from capstone participants while the run is active (deterministic replay would reveal the truth) | API test: `seed === null` and no `"seed"` in the view |
| Facilitator notes | Stripped for non-facilitators in `getRun` and `/api/scenarios` | API test |
| Browser | The capstone journey searches the rendered DOM for hidden keys in every room | `tests/e2e/capstone-journey.mjs`: 0 leaks |
| Previews | Simulated on the participant's information set: no unfired events, initiative truths redrawn from a published prior, published fit labels, no investigations; responses carry distributions only | `tests/engine/capstone-analysis.test.ts` (invariance to hidden truths, events and parameters); API test and journey (no hidden keys in the preview response) |
| Post-run | The debrief reveals the truth only after completion; counterfactual branches are refused (409) while a run is active | Debrief journey; API test |
| Shared market | Teams receive rival names, average prices and estimated shares only. Rival offers in detail, rival sales, the round record, market sizing and other teams' seeds stay on the server. Team seeds are derived per team, so teams cannot recover each other's initiative truths | API test (no `offers`, `rivalSales`, `potentialScale`, `shareFactor` in run responses); `tests/e2e/market-journey.mjs` (0 leaks in four participant states) |

Residual, accepted and disclosed:
- **What a preview still simulates as it is:**
  - CORE's latent market and competitor state;
  - modifiers from events that have already fired;
  - the size of benefits already announced as arriving next quarter.
- **What a participant could learn from that:** these effects appear in the next quarter's statements anyway. A preview can show their combined size up to one quarter earlier, as a distribution, not as values.

Not yet covered: source maps are not shipped in production builds, but no check asserts this. CORE and PI demonstrations still ship their configs (S-07).
