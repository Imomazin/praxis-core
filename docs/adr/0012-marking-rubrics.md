# ADR 0012: Marking rubrics aligned with module learning outcomes

Status: accepted (27 December 2026). Gap G-09.

## Context

Before this change, marks were a single number at each stage: first, second and agreed (ADR 0010). Universities assess against module learning outcomes using weighted criteria and an institutional marking scale, and assurance-of-learning reporting needs attainment per outcome. The simulation's own rubric produces *suggested* scores. It must stay separate from the academic rubric that markers apply.

## Decision

- **Model** (`src/lib/rubric.ts`, shared by server and client):
  - A rubric has learning outcomes, criteria and levels.
  - Each criterion has a title, a description of what markers look for, optional pointers to the evidence in Praxis, an integer weight, and the outcomes it assesses.
  - Levels are bands of 0–100.
- **Validation** (zod; the server is authoritative):
  - Weights sum to 100.
  - Every criterion maps to a known outcome, and every outcome is assessed by at least one criterion.
  - Ids are unique.
  - Levels are contiguous and cover 0–100.
- **Storage** (migration `0007_marking_rubrics.sql`, additive):
  - `assignments.rubric` (jsonb).
  - `assessment_marks.criteria` (jsonb), covered by the existing trigger that makes mark rows immutable.
- **Marking:**
  - With a rubric, a marker must score every criterion (0–100, one decimal place).
  - The server computes the mark as the weighted sum, to one decimal place. A typed total is not accepted.
  - First, blind second and agreed marking, the moderation rationale and release are unchanged. Blindness covers criterion scores as well as the total.
- **Locking:** only an administrator sets or removes the rubric, and only before the first mark is recorded. Every mark in an assignment therefore uses the same rubric.
- **What participants see:** after release, the participant sees the agreed criterion scores, levels and attainment per outcome. They never see first or second criterion scores or internal notes.
- **Assurance of learning:** the marking sheet reports the mean agreed attainment per outcome and how many runs fall in the lowest level. It is labelled as evidence for module review, not an accreditation claim.
- **Template:** a capstone template is offered as a starting point. Its outcomes are marked as placeholders, and its bands are an example to replace with the institution's scale. Neither is presented as an institutional or accreditation standard.
- **Audit:** `marking.rubric` records only the number of criteria and outcomes. Mark audit entries still carry no values.

## Consequences and limits

- One rubric per assignment, with no versioning across assignments and no shared rubric library yet.
- Level descriptors are per level, not per criterion and level (no full analytic grid).
- Attainment per outcome is a weight-averaged score. Mapping it to an institution's outcome-attainment thresholds is a configuration decision for the module team.
- CSV export of released marks with criterion scores remains G-22.
