# Operations as an institutional laboratory (`operations-riverbend`, `-savana`, `-nordwind`, version 1)

Status: **browser verified on a local production build; not deployed.** The scenarios are not validated with students, and every parameter is an illustrative teaching assumption.

## What changed
The weekly Operations model (`src/engine/operations/model.ts`) is unchanged. The formative, no-account lab at `/labs/operations` still runs it in the browser. `src/engine/operations/lab.ts` wraps the model in the persisted-run contract, which gives Operations:
- saved runs;
- cohort assignment;
- idempotent weekly submission;
- replay verification against stored state hashes;
- instructor events;
- previews, counterfactual branches and a debrief.

It is registered in `LAB_ENGINES`. Every switch over labs is exhaustive, so adding it forced an explicit case at each site. That also removed a counterfactual `else` that had silently treated any unknown lab as PI.

## Difficulty changes mechanics
`difficultyScenario` derives the scenario as experienced at each level from `DIFFICULTY_PROFILES`:

| Mechanism | Rule |
| --- | --- |
| Demand volatility | × (0.5 + 0.5 × profile volatility) |
| Disruption probability in the window | × (0.6 + 0.4 × profile volatility), capped at 0.95 |
| Primary delay outside the window | × (0.5 + 0.5 × profile volatility) |
| Supplier lead times | × lag multiplier, rounded, at least 1 week |

Previews are unavailable at levels where the profile disallows them.

## Instructor events
Each event applies only in the week it is queued for:
- **Port closure:** primary deliveries due that week are certain to slip.
- **Demand surge:** demand that week is 1.25 times what it would otherwise be.
- **Major equipment fault:** equipment condition drops by 0.2 before production.

## Debrief and scoring
Outcomes are scored 0–100 against the scenario targets:

| Measure | Zero at | Full marks at |
| --- | --- | --- |
| Service | half the target or below | the target or above |
| Cost | 40% above the target | the target or below |
| Carbon | 40% above the target | the target or below |

Carbon is then **credited only in proportion to service delivered**. This was a calibration fix. Before it, a policy that ordered nothing scored as well as the scenario default, because a business that does not operate emits nothing. A regression test now prevents that.

Robustness ("policy", 30%) replays the participant's exact decisions and recorded events in 32 other worlds, paired with the scenario default policy using common random numbers.

Reasoning (25%) uses the shared register-completeness measure. All scores are suggestions for instructor review.

## Limitations
- Open-loop replay understates adaptive policies.
- Emission factors are not a validated footprint.
- There is a single product and line. Multiple factories, bills of materials and lot tracking (mandate E5) are not built.
- There is no 3D or 2.5D operational world yet. The supply-flow strip is 2D and drawn from state.
- The configuration is visible to participants, as in the formative lab. This is acceptable because Operations has no assessed hidden parameters beyond future random draws.
