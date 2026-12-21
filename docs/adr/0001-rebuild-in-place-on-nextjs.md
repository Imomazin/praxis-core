# ADR 0001: Rebuild in place on Next.js and TypeScript; keep the legacy code

Status: accepted (2026-12)

## Context

The previous implementation was a static site with serverless functions. Its simulation logic lived in the browser, and it was hard to test. The mandate forbids creating a replacement repository or discarding historical evidence.

## Decision

Rebuild in the same repository:

- Next.js App Router, React and strict TypeScript.
- The previous code is moved unchanged to `legacy/`, and git history is preserved.
- Work happens on a development branch. `main` is not overwritten until acceptance.

## Consequences

- One deployable app serves the pages and the API.
- Server code is marked `server-only`.
- The legacy code is not built or served. It stays in the repository as reference and evidence.
