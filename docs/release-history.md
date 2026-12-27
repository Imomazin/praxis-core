# Release history

All work is on branch `claude/charming-bohr-w9cb67`. `main` has not been changed and still holds the legacy implementation.

| Commit | Summary |
| --- | --- |
| 72fada1 | Last state of `main` before redevelopment: legacy static site and Neon-backed functions (preserved in `legacy/`) |
| 24177a6 | Redevelopment foundation: legacy moved, deterministic kernel, PRAXIS CORE engine |
| 88f8262 | PRAXIS PI engine: project intelligence vertical slice |
| 0332408 | Persistence, auth and tenant-scoped API |
| d379e73 | Interface: workspaces, debriefs, cohorts, demonstrations, public pages; browser journeys |
| (this commit) | Documentation, registers, ADRs and end-to-end evidence |

## Promotion to production

Not done. All of the following are required first:

1. Confirm which Vercel project should serve PRAXIS, so that the `lumina-simulation-core` project and Lumina ONE are not affected.
2. Approve the Neon production migration.
3. Set `DATABASE_URL` and `SESSION_SECRET` in the hosting environment.
4. Verify domain ownership before any DNS change.
5. Run the acceptance checks in `docs/registers/testing.md` on the deployed preview, including Core Web Vitals.
6. Merge to `main` through a reviewed pull request.
