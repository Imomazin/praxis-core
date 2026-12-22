# ADR 0008: Shared markets for capstone teams: three-phase clearing with stored rounds

Status: accepted (2026-12-22)

## Context
Backlog item 8 asks for capstone teams to compete in one market. Each team must keep its own enterprise (ledger, workforce, plant, initiatives with hidden truths). Demand, however, must respond to every team's prices, quality and reach. The engine is deterministic and every run must still replay exactly from stored data. Teams commit at different times, and a facilitator must be able to close a round.

## Decision
1. **Each team keeps its own state; only demand is shared.** `stepCore` accepts an optional `market` context: a shared market seed, the rivals' offers, a market-size scale and (in the final phase) the rivals' sales. Without it, the step is unchanged. Golden replay hashes for every single-player scenario are pinned in `tests/engine/golden-replay.test.ts`, and they are identical before and after this change.
2. **A round clears in three phases** (`clearCapstoneMarket` in `src/engine/capstone/market.ts`):
   - each team is stepped alone to fix its offer;
   - each team is stepped against every rival offer, which sets demand and sales;
   - the final step adds the rivals' sales, so market shares agree across teams.
   Each phase begins from the team's own pre-round state.
3. **Seeds.** The market seed (the assignment seed) drives the economy, demand, competitors and market-wide events. Each team's seed is derived from the market seed and its team id. It drives that team's private draws: initiative truths, breakdowns and audit findings. Teams therefore share an economy but cannot infer each other's hidden truths.
4. **Order independence.** In market mode, alternatives and sums are put in a canonical order (sorted by firm, then product). The results are therefore bit-identical whatever order the teams commit in. A test enforces this.
5. **Market sizing.** `marketSetup` measures with the engine itself how much a market with N symmetric teams must grow so that one team's demand matches a solo run (`potentialScale`). It also measures each team's fair share (`shareFactor`). The board restates share targets by that factor and says so in its reasons.
6. **Persistence (migration 0004, additive).**
   - `sim_markets`: one per market-mode assignment.
   - `sim_market_submissions`: committed quarters waiting for the round.
   - `sim_market_rounds`: immutable; every offer and sale.
   - `sim_sessions.market_id` / `market_label`.
   Clearing locks the market row, then every run in id order. It writes each run's decisions, snapshot and state and the round record in one transaction.
7. **Replay.** Verification, the debrief benchmark and counterfactual branches rebuild each quarter's market context from the stored round. In a branch, rivals are held as they actually played (open loop), and the branch says so. Previews assume that rivals repeat their last cleared offer, or match the team's opening offer before the first round; the preview's basis states this.

## Consequences
- Teams that start after the first round clears cannot join that market, because its size is fixed.
- A team whose enterprise fails leaves the market. The remaining teams continue, with no further restatement of market size (a limitation).
- Participants see other teams' names, average prices and an estimate of their share. They never see other teams' decisions, offers in detail, sales or the round record. An API test and the market journey enforce this.
- Decision rights within each team follow ADR 0009 (only the chief executive commits a team's quarter).
