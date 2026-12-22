# ADR 0010: Marking, blind second marking, moderation and release

Status: accepted (2026-12-22)

## Context
The simulations produce suggested rubric scores. The mandate says nothing may automatically become an official grade without configured academic approval, and that there must be no automatic allegations of misconduct. Backlog item 10 asks for a data model and workflow for marks, second marking, moderation and release.

## Decision
1. **The simulation suggests; people mark.** A suggested score is evidence on the marking sheet. It is copied into each mark row for the record, but it never becomes a mark by itself.
2. **Three stages per run** (`assessment_marks`, migration 0005):
   - **First:** any facilitator or administrator of the organisation.
   - **Second:** optional, set per assignment. It must come from a different person than the first mark, and it is blind: until both marks exist, each marker sees only their own.
   - **Agreed:** needs the first mark, and the second where required. If the two differ by more than the assignment's threshold, a written moderation rationale is required.
3. **Marks are never edited.** A database trigger rejects updates; the only exception is a deleted marker's id becoming null. A revised agreed mark is a new row, and the latest counts, so the history stays.
4. **Release is the academic approval step.** Only an organisation administrator can release, only for a whole assignment, and only when every run in it has an agreed mark. After release, nothing can be marked and the policy cannot change.
5. **Participants see only released marks:** the agreed mark and the feedback written for them, on their debrief. They never see marker notes, the moderation rationale, the first or second marks, or who marked.
6. **The audit log records each step** (policy change, each mark, release) without mark values.
7. **No automatic flags of any kind.** Nothing in the workflow labels a run or a participant as suspect.

## Consequences
- With a single facilitator, second marking cannot be used (the second marker must be a different person). There is not yet a way in the product to add a colleague facilitator to a workspace; that belongs with identity lifecycle (backlog item 12).
- Suggested scores appear on the marking sheet only after someone has opened the run's debrief, which computes and caches them.
- The cohort CSV export does not yet include released marks.
- Marks are out of 100 with at most one decimal place. Grade bands, rubric-dimension marks, extensions and late penalties are not modelled.
