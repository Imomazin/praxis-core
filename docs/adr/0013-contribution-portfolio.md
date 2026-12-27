# ADR 0013: Contribution portfolio and individual marks within teams

Status: accepted (27 December 2026). Gap G-10.

## Context

Team runs share one company, so the team was the only unit of assessment: one official mark per run. Institutions marking group work need evidence of each person's part, and often an individual mark. ADR 0009 already enforces executive roles, which tells us which sections a member is *allowed* to change. It does not record what each member actually did.

## Decision

- **Contribution record** (`sim_contributions`, written only by the server):
  - Each draft save in a team run records the sections that changed against the stored draft. These are role sections for CORE and CAPSTONE, and top-level decision keys elsewhere, plus "Decision record" when the register changed.
  - Saves that change nothing are not recorded.
  - Each commit records who committed. Commits come from `submitPeriod` and from market commits; a facilitator's close-round is not counted as a member's commit.
  - Autosave runs about 1.2 seconds after an edit, so the record is one summary row per member, quarter and action: sections changed, number of saves, and first and last times. It is not a keystroke log.
  - The interface labels it, everywhere it appears, as an activity record and not a measure of quality.
- **Reflections** (`sim_reflections`):
  - After the run, each member writes a reflection with two fields: their contribution, and what they learned.
  - They can save it and then submit it. Submission is final, enforced by a database trigger.
  - Unsubmitted reflections close at release. Markers see a reflection only once it is submitted.
- **Transparency:** a member sees their own record before writing their reflection, and is told that markers see the same record for every member.
- **Individual marks** (`assignments.marking.individualMarks`, team and market assignments only, locked with the rest of the policy at the first mark):
  - After the team's agreed mark, the marker records an agreed individual mark for each member, defaulting to the team mark. Rows are stored as `assessment_marks` with `individual = true` and `member_id`, and are immutable like every other mark row.
  - A mark that differs from the team's needs a rationale citing the evidence.
  - Release requires an individual mark for every member.
  - Each member sees only their own mark, alongside the team's mark (and the team's rubric breakdown, if there is one). They never see another member's mark or any rationale.
- **What is deliberately absent:** peer ratings, automated contribution scores, and any inference about personality, effort or leadership. The evidence informs a human marker; it never sets a mark.
- **Audit:** `mark.individual` and `reflection.submit` entries carry no values or text.

## Consequences and limits

- The record captures changes to the shared draft, not discussion, analysis done offline, or who argued for what. Markers must read the reflections and use judgement; the interface says so.
- A member who only advises (for example a chief executive who leaves the draft defaults in place) shows few changes but still commits. The record is evidence, not a verdict.
- Individual marks are single numbers. The rubric applies to the team mark. There is no second marking of individual marks; moderation applies to the team mark.
- A team's membership is frozen once its run starts (PR 9), so the member list is stable for marking.
