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
- Previews and counterfactual branches are not available for capstone runs.
- There is no multiplayer market clearing: each team plays its own world against scripted competitors.
- All parameters are illustrative assumptions. Nothing here is an estimate of real project performance.
