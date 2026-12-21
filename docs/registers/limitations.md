# Known limitations

- **PI forecasts** assume the planned team sizes. Staffing changes shift true progress but not the participant-facing forecast.
- **PI governance evaluation** in the debrief values each call against the true state at that moment. This is a deliberate hindsight lens, and the debrief says so.
- **Calibration** of scenario parameters is plausibility-based. The scenarios have not been validated against empirical data or with pilot cohorts.
- **Teams** share one run. Role-restricted editing is not built.
- **Research mode** (consented export, anonymisation) is not built.
- **Accounts:** there is no password reset, email verification or account deletion.
- **Demonstrations** expose scenario configs in the browser (security S-07).
- **Release tagging:** a baseline tag push for the pre-redevelopment state was refused by the git proxy. The legacy state remains identifiable at commit 72fada1.
- **Deployment:**
  - Not verified. The deployed hosts and the `ambidexters.com` domains were not reachable from the build environment.
  - The repository appears linked to two Vercel projects (one named `lumina-simulation-core`). This must be resolved before any deployment, so that Lumina ONE is not affected.
- **Neon:** the production branch has not been migrated.
- **Not yet measured:** Core Web Vitals and manual screen-reader testing.

- **OPERATIONS:** The standalone formative lab is not yet included in the persistent registry, cohorts, team editing or assessment. All three illustrative scenarios share a single-product assembly model. No age-dependent backlogs, food expiry, multi-product BOM, revenue accounting or validated lifecycle carbon inventory. Export the JSON before leaving the page.
- **Capstone (Kestrel):**
  - Single-team worlds against scripted competitors. There is no shared market clearing between human teams yet.
  - No decision previews, counterfactual branches, attribution or luck analysis.
  - Cumulative economic profit over eight quarters understates capability built late; there is no terminal-value measure.
  - The parameters are illustrative and not empirically calibrated (see `docs/scenarios/capstone-kestrel.md`).
  - The 12-week campaign map is fixed in the scenario. Instructors cannot yet edit weeks, resources or assessment.
- **Visual identity:**
  - The lab hero videos and scenario photographs are earlier media, now cool-graded. Their licences still need verifying (asset register).
  - The signed-in workspaces were checked by the journeys but have not yet been redesigned around the command-centre layout.
  - There is no manual screen-reader pass yet.
- **Operations** is still outside the persistent institutional registry. `LAB_ENGINES` now makes adding it a typed, exhaustive change.
