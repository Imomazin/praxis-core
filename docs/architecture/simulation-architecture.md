# Simulation architecture

This document describes how a decision becomes an outcome in PRAXIS, and which guarantees hold at each step. It complements `docs/architecture.md` (application layers) and `docs/simulation-constitution.md` (principles).

## 1. Layers

```
decisions (JSON) ──► sanitise (clamp to legal ranges, per lab)
                 ──► step(config, state, decisions, injected events)    pure, seeded
                      ├─ economy and events        kernel/events.ts, rng.ts
                      ├─ market clearing           core/model.ts (logit share), capstone/market.ts (shared)
                      ├─ operations and supply     production, capacity, suppliers, lead times
                      ├─ people                    hiring pipeline lags, engagement, turnover
                      ├─ innovation and projects   capstone initiatives as projects
                      ├─ ledger postings           kernel/ledger.ts (double entry)
                      └─ close period              statements + identity checks + KPIs + traces
                 ──► derived analytics (read-only) finance/analytics.ts, core/analysis.ts, capstone/analysis.ts
                 ──► views                         participant view (hidden state removed), instructor lens
```

## 2. Guarantees

| Guarantee | Mechanism | Test |
| --- | --- | --- |
| Determinism | Every random draw comes from `stream(seed, period, key)`, so mechanisms cannot disturb each other's draws | `golden-replay.test.ts` (fixed hashes), `/api/runs/:id/verify` |
| Accounting integrity | Every cash or value movement is a balanced journal entry; the statements are derived, never computed separately | `core.test.ts`, `finance.test.ts` (320 random-decision runs) |
| No manufactured performance | Analytics read closed statements and cannot write state | Economic profit recomputed equals the engine KPI to 1e-6 |
| Hidden state | Truths such as supplier reliability, initiative true cost and threats are removed by `*PublicConfig` and `participantView`; the capstone config is server-only | Bundle check, journey leak checks, analysis invariance tests |
| Order independence in shared markets | Canonical ordering and three-phase clearing | `capstone-market.test.ts` |
| Fairness | One market seed per assignment; teams face the same economy and events | Same test |

## 3. Causal map (CORE enterprise; the capstone wraps it)

| Variable | Driven by | Delay | Units | Feeds |
| --- | --- | --- | --- | --- |
| Segment demand share | Relative price (log), quality, awareness, reach, service, sustainability, credit terms, against an outside option | Same quarter; awareness decays | Share 0..1 | Units sold, revenue |
| Awareness | Marketing spend (diminishing returns), decay | Carries over | 0..1 | Demand |
| Units available | Production plan, capacity, labour hours, materials | Capacity orders arrive after a lead time | Units | Fill rate, stockouts, inventory |
| Materials | Supplier allocation, reliability (hidden), lead time, disruption events | Lead time in weeks | Units | Production |
| Labour capacity | Headcount, skill, engagement, overtime | Hires arrive after a pipeline lag | Hours | Production, quality |
| Engagement and turnover | Wage index, training, workload, redundancies | Smoothed over quarters | 0..1, rate | Productivity, leavers |
| Quality and defects | Process improvement, maintenance, supplier quality, skill | Cumulative | Rate | Demand, rework cost |
| Cash and financing | Operating cash, capex, debt, equity, dividends; emergency borrowing below the minimum cash | Same quarter | Currency | Interest, covenant |
| Economic profit | NOPAT − capital employed × scenario charge (`finance.capitalChargePerQuarter`) | Same quarter | Currency | Board targets (capstone) |
| Board confidence (capstone) | Targets, covenant, posture consistency, approvals | Quarterly | 0..1 | Budget approval |

Each mechanism writes a `MechanismTrace` with its inputs and outputs, and the debrief shows these traces.

## 4. Finance analytics (added 23 December 2026)

- `src/engine/finance/rates.ts`: the capital charge as a named scenario parameter. The default is 2.5% a quarter, as before, so saved runs replay unchanged.
- `src/engine/finance/analytics.ts`: NOPAT, capital employed, ROIC, capital charge, economic profit, free cash flow, leverage against the covenant (trailing EBITDA), cash headroom, interest cover, income-statement variance, and a revenue price/volume bridge that reconciles exactly.
- `src/engine/finance/appraisal.ts`: NPV, IRR (bracketed bisection; reports when there is no IRR or several), payback and discounted payback, and rate conversion.
- UI: the capstone Finance room (`src/capstone/FinanceRoom.tsx`).

## 5. Versioning and replay

- Every saved run stores its engine version, scenario version, seed, decisions and injected events, plus a state hash after each period.
- A change that alters outputs must bump the engine version and update the golden hashes together. The finance increment changed no outputs.
