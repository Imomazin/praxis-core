# ADR 0009: Executive roles with decision rights enforced on the server

Status: accepted (2026-12-22)

## Context
Before this change, members of a team run shared one draft, and any member could edit or commit any decision. Backlog item 9 asks for executive roles whose decision rights the server enforces. Small teams must still be able to play, and existing team runs must not break.

## Decision
1. **Five roles, each owning fixed decision sections** (`src/engine/roles.ts`):

   | Role | Owns |
   | --- | --- |
   | Chief executive | Board (posture, initiatives, sponsor decisions) and investigations |
   | Finance director | Finance |
   | Operations director | Operations and supply |
   | Commercial director | Commercial and innovation |
   | People director | People |

   CORE uses the same map without the board sections.
2. **Rights apply once a team has a chief executive.** Without one, every member edits everything, as before. Sections of roles nobody holds fall to the chief executive. A member with no role in a team that has a chief executive is read only.
3. **Drafts merge by section** (`src/server/rights.ts`). A save applies only the saver's own sections to the latest stored draft, under the run's row lock. Because sections are disjoint, two directors saving at once do not overwrite each other, and the row-version conflict check is not needed. Other sections in the request are ignored, whatever the client sends.
4. **Only the chief executive commits.** The committed decisions are the stored draft with the chief executive's own sections taken from the request. So a forged request cannot change another director's section at commit time. This applies to ordinary team runs and to shared-market submissions.
5. **The chief executive keeps the decision register** (rationale, assumptions, predictions) for the quarter. Register edits from other members are not stored.
6. **Role assignment** is a facilitator action on the cohort page. It is validated: a known role, one holder per role per team (the team row is locked), and moving a member to another team clears their role. It is recorded in the audit log.
7. The browser shows other members' sections as read only (a disabled fieldset with the owner's name). It follows teammates' sections and the chief executive's commit by re-reading the run every 6 seconds. This is a convenience: the server is the authority.

## Consequences
- Team members see each other's names and roles within their own team only.
- Updates arrive by polling, not push, so a teammate's change can take up to about 6 seconds to appear.
- There is no per-role preview; any member can run the team preview.
- PI and OPERATIONS team runs are unaffected (roles do not apply to them).
