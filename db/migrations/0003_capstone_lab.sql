-- 0003: allow the integrated capstone lab.
--
-- Additive and non-destructive: widens two CHECK constraints so that
-- scenario_versions.lab and sim_sessions.lab may hold 'capstone'. No rows are
-- changed and no column is altered or dropped. Every existing value remains
-- valid under the new constraints.
--
-- Rollback (only if no capstone rows exist):
--   alter table scenario_versions drop constraint scenario_versions_lab_check,
--     add constraint scenario_versions_lab_check check (lab in ('core','pi','strategy','operations','leadership'));
--   alter table sim_sessions drop constraint sim_sessions_lab_check,
--     add constraint sim_sessions_lab_check check (lab in ('core','pi','strategy','operations','leadership'));

alter table scenario_versions drop constraint if exists scenario_versions_lab_check;
alter table scenario_versions add constraint scenario_versions_lab_check
  check (lab in ('core', 'pi', 'capstone', 'strategy', 'operations', 'leadership'));

alter table sim_sessions drop constraint if exists sim_sessions_lab_check;
alter table sim_sessions add constraint sim_sessions_lab_check
  check (lab in ('core', 'pi', 'capstone', 'strategy', 'operations', 'leadership'));
