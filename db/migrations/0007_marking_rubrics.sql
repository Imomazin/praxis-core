-- 0007: marking rubrics aligned with learning outcomes.
--
-- Additive and non-destructive: two nullable columns. Nothing is dropped,
-- renamed or rewritten. Existing marks keep criteria = null (unstructured).
--
-- Rollback (only if no rubric marks exist):
--   alter table assessment_marks drop column if exists criteria;
--   alter table assignments drop column if exists rubric;

-- The assignment's rubric: outcomes, weighted criteria and level bands.
-- Frozen with the marking policy once the first mark is recorded.
alter table assignments add column if not exists rubric jsonb;
-- Criterion scores behind a mark (criterion id -> 0..100). The mark is their
-- weighted sum, computed by the server. Covered by the existing immutability trigger.
alter table assessment_marks add column if not exists criteria jsonb;
