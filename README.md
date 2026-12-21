# PRAXIS

An experiential management laboratory from Ambidexters. Participants run an organisation or a programme through a sequence of decision periods in a deterministic, auditable simulation. Afterwards they see what was hidden, what drove their results and how much was luck, and they can branch from any period to test an alternative.

This repository holds the redeveloped platform. The previous static implementation is preserved unchanged in [`legacy/`](legacy/).

## What works today

| Area | Status |
| --- | --- |
| **PRAXIS CORE** (enterprise management) | Built and tested. 4 scenarios, 8 quarters each, double-entry accounting |
| **PRAXIS PI** (project intelligence) | Built and tested as a vertical slice. 1 scenario (Northbridge Health), 12 four-week periods |
| Strategy, Operations, Leadership and Studio labs | Not started. They are listed as "in development", with no buttons |
| Accounts, cohorts, assignments, teams, event injection, CSV export | Built, with API tests and browser journeys |
| Debrief: assessment, hidden truths, attribution, luck analysis, counterfactual branches | Built for both labs |
| Demonstration mode with no account | Built. The engine runs in the browser, and the run is clearly labelled as not saved |
| SSO, LTI, email, billing, analytics, AI assistance | Not started. The `/status` page says so |

The live status of every feature and integration is shown at `/status` and kept in [`docs/registers/`](docs/registers/).

## Run it locally

Requirements: Node 20+ and PostgreSQL 16 binaries for the local database.

Start a disposable database on port 54329. This also prints the connection strings:

```bash
npm run db:local
```

Install dependencies:

```bash
npm ci
```

Apply the migrations to the local database:

```bash
DATABASE_URL=postgres://praxis@127.0.0.1:54329/praxis npm run db:migrate
```

Start the development server:

```bash
DATABASE_URL=postgres://praxis@127.0.0.1:54329/praxis SESSION_SECRET=$(openssl rand -hex 32) npm run dev
```

Without `DATABASE_URL`, the public pages and demonstrations still work. Accounts and saved runs report that they are unavailable rather than failing silently.

## Tests

Run the simulation kernel, CORE, PI, and persistence/replay tests:

```bash
npm run test:engine
```

Run the database-backed platform tests (uses the local test database):

```bash
npm run test:api
```

Run the browser journeys and axe WCAG scans against a running server:

```bash
BASE_URL=http://localhost:3000 npm run e2e
```

## Documentation

- [Architecture](docs/architecture.md)
- [Architecture decision records](docs/adr/)
- [Design system](docs/design-system.md)
- [Registers](docs/registers/): implementation, integrations, security, assets, scenarios, frameworks, testing, known limitations, competitive benchmark
- [Release history](docs/release-history.md)
- [Evidence](docs/evidence/): engine benchmark, end-to-end report and screenshots

## Configuration

Copy `.env.example` to `.env`. Secrets are never committed. `DATABASE_URL` and `SESSION_SECRET` are read only on the server.
