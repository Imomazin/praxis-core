# Capstone scenario: Kestrel (`capstone-kestrel`, version 1)

Status: **Browser verified on a local production build. Not deployed.** The scenario is not validated with students, and its figures are illustrative.

## What it is

The CORE Kestrel enterprise (fictional), used unchanged as one persistent world: markets, competitors, suppliers, workforce, plant, ledger and events. The capstone adds the following on top.

| Layer | Mechanism | Where |
| --- | --- | --- |
| Appointment | Role, mandate, inherited problems, constraints | `appointment` in `src/engine/capstone/scenarios/kestrel-group.ts` |
| Board | Confidence 0.05–0.95 (opening 0.60). Budgets above £250k are approved only while confidence ≥ 0.45. Off-strategy approvals cost confidence; a posture change after Q2 costs 0.12. | `stepCapstone`, `judgeBoard` |
| Posture | Cost leadership, differentiation, focus (Porter, 1980), each with two targets judged against a glide path from the Q1 position to the target by Q8 | `postures`, `glideTarget` |
| Initiatives | Seven, each with budget, planned quarters, capital share, benefits on completion, optional ongoing benefits, output disruption and a benefit window | `initiatives` |
| Project truth (hidden) | True cost = budget × exp(N(0.06, σc·volatility)); true quarters = plan × exp(N(0.08, σd·volatility)) × lag multiplier; reporting bias U(0.05, 0.20) | `stepCapstone` step 2 |
| Accounting | Spend posts once through the CORE ledger: capital to PP&E (assets under construction, not depreciated until commissioned the quarter after completion) and the rest to the named expense account. Cancelling writes off AUC through depreciation and impairment. | `ProgrammeInput` in `src/engine/core/model.ts` |
| Intelligence | Board memo, ledger facts, cash-runway estimate, project reports (audit costs 2 points), forecasts of scheduled public events, rumours of hidden events, risk signals (at most every third quarter), workforce signals, noisy competitor estimates, noise rumours. Attention budget by difficulty (8/6/5/4). | `generateIntel` |
| Campaign | 12-week module map; weeks 2–9 each close one quarter | `campaign.weeks` |

## Calibration evidence (measured, not tuned to a target)

Intermediate difficulty, 12 seeds, default functional decisions except as stated:

| Plan | Mean cumulative economic profit | Mean final board confidence | Insolvent |
| --- | --- | --- | --- |
| Hold course (cost posture, no initiatives) | −£853k | 0.32 | 0/12 |
| Planning system + academy (cost) | −£962k | 0.46 | 0/12 |
| Premium pricing only (differentiation) | −£616k | 0.29 | 0/12 |
| Every initiative at once | −£1.69m | 0.30 | 12/12 |
| Connected range + brand, launched with default (zero) marketing | −£1.57m | 0.19 | 0/12 |

What this shows, and what the debrief should draw out:

- Over eight quarters, capital-heavy initiatives seldom repay their cost in cumulative economic profit. The board nonetheless rewards a coherent capability plan. That tension between the short and long term is deliberate.
- Initiatives pay back only with complementary functional decisions. For example, launch a range with marketing behind it, reduce hours after automation, and price to the posture.
- Over-commitment exhausts liquidity.

Three of these properties are enforced as tests ("calibration properties" in `tests/engine/capstone.test.ts`).

## Known limitations

- There is no terminal-value or enterprise-position measure, so cumulative economic profit understates capability built late in the campaign.
- Previews cover one quarter only and simulate the participant's information set, not the actual world (see below). There is still no attribution or luck analysis for the capstone.
- In a shared market (an assignment mode), the market size is fixed when the first round clears. Previews assume rivals repeat their last offer, and branches hold rivals as they played.
- All parameters are illustrative assumptions. Nothing here is an estimate of real project performance.

## Previews and counterfactual branches

**Preview (during play).** This is on the server, takes about 0.5 s and is not available at difficulties without previews. It simulates the next quarter in 60 worlds, but only the world the participant's own information describes:

- **Events:** scenario events that have not yet fired are removed, and queued instructor events are dropped.
- **Running initiatives:** their true cost, duration, progress and reporting bias are discarded. In each world they are redrawn from the published reference-class prior below, conditioned on the business case, spend to date, the quarters the initiative has been active, its pace and the latest audit.
- **Initiatives proposed in the draft:** drawn from the same published prior.
- **Strategic fit:** uses the published label: strong fit 0.6, fits 0.3, neutral 0, conflicts −0.5.
- **Investigations:** left out.

The reference-class prior (`PREVIEW_PRIOR` in `src/engine/capstone/analysis.ts`):

| Quantity | Median overrun | Log-normal spread |
| --- | --- | --- |
| Cost | +6% | 0.2 |
| Duration | +8% | 0.3 |

Reporting optimism is drawn uniformly between 5 and 20 points.

This is a teaching assumption. It is not an empirical estimate.

Tests assert that the preview is identical when any of these change:
- the run's hidden initiative truths or rumour findings;
- unfired event effects;
- the scenario's hidden uncertainty parameters;
- investigations or queued instructor events.

**Branch (after the run).** The participant picks a quarter and changes the posture, the initiatives proposed and the action on any running initiative. The rest of the campaign is then replayed in the same world, holding the operating decisions and later board choices. Later actions follow the initiative rather than the project id, so "cancel the planning system in Q6" still applies if it started a quarter later. It is open-loop, so it understates a participant who would have adapted.

## Shared market (assignment mode)

A facilitator can set a capstone assignment to **Shared market**. Each team in the cohort runs its own Kestrel, and all of them sell to the same customers, alongside the scenario's scripted competitors.

- A quarter clears when every team still playing has committed, or when the facilitator closes the round. A closed round submits each missing team's saved draft, and the audit log records it.
- The economy, demand, competitors and market-wide events are common to all teams. Initiative truths, breakdowns and audit findings are drawn privately for each team.
- The market is enlarged so that a team's opening demand matches the single-team scenario. Board share targets are restated for the number of teams; for example, the 34% target becomes 25% with two teams. The board's reasons show the restated figure.
- Participants see other teams' names, average prices and an estimated share, never their decisions.
- Design and evidence: `docs/adr/0008-shared-market-clearing.md`.
