# ADR 0014: Debt maturities and the board budget (G-05)

Status: accepted (implemented on `claude/charming-bohr-w9cb67`; not deployed)

## Context

Term debt was a single balance: it never fell due, so learners never had to plan a refinancing. Nor could the board set a budget and explain results against it. Both are standard in finance teaching. Neither can be bolted on as a score: they have to come out of the ledger.

## Decision

**Tranches, opt-in per scenario.** `finance.debtSchedule` lists the opening facilities, each with an amount and a maturity quarter; their total must equal `openingTermDebt`, or initialisation fails. When a scenario has a schedule:

- Each quarter, matured tranches are repaid from cash, as a ledger movement, *before* any new borrowing. A cash shortfall then follows the existing liquidity rules: the revolver first, then the emergency bridge. A maturity wall is therefore a real cash call, not a penalty.
- A new draw (still limited by the bank's multiple of trailing EBITDA) becomes a tranche maturing `newDrawTermQuarters` later.
- A voluntary repayment retires the earliest-maturing tranches first.
- The period record lists what matured, what was drawn and repaid, and the closing tranches. A notice tells learners when debt matured.

Interest is unchanged: the opening term balance times the base rate plus the term spread. Tranches do not carry their own rates; that is a possible extension.

**Budget, optional per quarter.** `finance.budget` in the decisions holds revenue, EBITDA and closing cash. It never feeds the simulation; a test asserts that statements are identical with and without it. It is sanitised, and absent unless set, so stored decisions without one replay unchanged. The variance (`src/engine/finance/debt-budget.ts`) is read from the closed statements. Operating costs are defined as revenue minus EBITDA, in both the budget and the actuals, so the EBITDA variance equals the revenue variance minus the cost variance exactly. Every quarter in the tests checks this.

**Versioning.** Halden Advisory is published as version 2 with two facilities: €200k due in quarter 3 and €400k due in quarter 6, with new draws repayable after 8 quarters. Runs started on version 1 keep their stored configuration, which has no schedule. A test pins the hash of the version 2 config minus the schedule to the version 1 hash, and the golden replays run on that configuration, so their hashes are unchanged. The engine version string is unchanged too: for any configuration without a schedule, the engine's behaviour is identical.

## Consequences

- The CORE finance decisions show the maturity ladder, warn about the next quarter's maturity, and take the budget. The statements tab, and the capstone finance room, show budget against actual.
- Only Halden has a schedule. Kestrel, Ledgerline and Adebayo, and so the capstone, keep a single term balance until their content is revised and republished.
- Budgets carry forward into the next quarter's draft, like every other decision; learners change or clear them.
