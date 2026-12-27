# ADR 0011: Individual board examination from each participant's own results

Status: accepted (23 December 2026). Gap G-08.

## Context

Company performance is not an adequate proxy for individual learning. Benchmarks such as Capsim's Comp-XM "Board Queries" ask questions drawn from each participant's own results. Praxis had suggested rubric scores and moderated marks, but nothing individual for team runs, and no examination of a student's reading of their own accounts.

## Decision

- **Engine** (`src/engine/exam/board-exam.ts`, pure, deterministic):
  - Each paper has six objective questions and two written board-defence questions.
  - The objective questions cover gross margin, economic profit, annualised ROIC, free cash flow, current ratio, price effect, share of demand served, covenant status, best value-creating quarter and largest adverse variance. Each one shows an exhibit of figures from the run's reconciled statements, and its key is computed from exactly those figures.
  - The seed is `run id : user id`, so team members get different papers on the same results.
  - Questions with trivial answers are not set; for example, a price-effect question is skipped when the price did not change.
- **Storage** (migration `0006_board_examinations.sql`, additive):
  - One `exam_attempts` row per participant and run holds the issued paper, its keys, the answers and the objective score.
  - A trigger fixes the paper once issued and freezes the whole attempt on submission.
- **Policy:** `assignments.marking.exam`, set on the marking page by an administrator. It locks with the rest of the policy at the first mark, and cannot be switched off once anyone has opened a paper.
- **Confidentiality:** keys stay on the server. Before release the participant receives only questions, exhibits and their own answers, with no score. After release they see their worked answers. Unopened papers close at release.
- **Academic control:**
  - The objective score is labelled as a suggestion and shown to markers with the written answers.
  - It never becomes a mark: marks still go through first, (blind) second and agreed marking, and administrator release (ADR 0010).
  - The audit log records `exam.start` and `exam.submit` without scores.
- **No AI** is involved in generating or scoring papers.

## Consequences and limits

- Supported for CORE and CAPSTONE runs. PI and Operations runs have no examination yet.
- For team runs each member is examined individually, but the official mark is still per run. Individual marks within a team need the contribution portfolio (G-10).
- There is no time limit or invigilation, so the examination is open-book by design. Word counts are guidance; the server enforces a 4,000-character limit.
- The question set is fixed per engine version (`board-exam-1`). Instructor-authored questions are future work alongside rubrics (G-09).
