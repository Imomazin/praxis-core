# ADR 0006: Demonstrations run the engine in the browser

Status: accepted

## Decision

Visitors can try CORE and PI without an account:

- The same engine and workspace components run against an in-browser adapter.
- Progress is kept in `sessionStorage` and labelled "Demonstration · not saved".
- Debriefs are computed in the browser.

## Consequences

- There is no database load from anonymous traffic, and no critical state in browser storage.
- Scenario configs, including hidden parameters, ship in the client bundle. A determined user could read a scenario's fixed hidden truths. This is recorded as security item S-07. Before high-stakes assessed use, assessed scenarios should use versions that are not exposed to demonstrations.
