/**
 * Contribution portfolio journey against a running PRAXIS server.
 *
 *   BASE_URL=http://localhost:3100 node tests/e2e/portfolio-journey.mjs
 *
 * A facilitator sets a CAPSTONE team assignment with executive roles and turns
 * on individual marks within teams. The finance director changes the dividend
 * through the interface; the chief executive plays the run to the end. The
 * finance director sees their own recorded contribution and submits a
 * reflection. The marker sees each member's record and the submitted
 * reflection, records the team mark and an individual mark for each member
 * (a different one needs a rationale), and releases. Each member's debrief
 * shows their own mark and the team's. Checks: axe, console.
 * Writes screenshots to docs/evidence/portfolio/.
 */
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const AXE = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
const BASE = process.env.BASE_URL ?? 'http://localhost:3100';
const OUT = path.resolve(process.env.E2E_OUT ?? 'docs/evidence/portfolio');
fs.mkdirSync(OUT, { recursive: true });
const report = { base: BASE, startedAt: new Date().toISOString(), steps: [], axe: [], consoleErrors: [], failures: [] };
const stamp = Date.now().toString(36);
const log = (...a) => console.log('[portfolio]', ...a);
const desktop = { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, reducedMotion: 'reduce' };

async function shot(page, name, full = false) {
  await page.waitForLoadState('networkidle');
  await page.screenshot({ path: path.join(OUT, `${name}.jpg`), type: 'jpeg', quality: 74, fullPage: full });
}
async function axe(page, name) {
  await page.waitForLoadState('networkidle');
  await page.addScriptTag({ content: AXE });
  const r = await page.evaluate(async () => {
    // eslint-disable-next-line no-undef
    const res = await axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] } });
    return res.violations.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.length, detail: v.nodes.slice(0, 3).map((n) => n.html.slice(0, 140)) }));
  });
  report.axe.push({ page: name, violations: r });
  log(`axe ${name}: ${r.length} violation type(s)`, r.map((v) => `${v.id}(${v.nodes})`).join(' '));
  if (r.some((v) => v.impact === 'serious' || v.impact === 'critical')) throw new Error(`axe serious/critical on ${name}: ${JSON.stringify(r)}`);
}
let current;
async function step(name, fn) {
  const t0 = Date.now();
  try {
    await fn();
    report.steps.push({ name, ok: true, ms: Date.now() - t0 });
    log(`✓ ${name}`);
  } catch (e) {
    report.steps.push({ name, ok: false, error: String(e).slice(0, 1200) });
    report.failures.push(name);
    log(`✕ ${name}: ${e}`);
    if (current) await current.screenshot({ path: path.join(OUT, `fail-${name.replace(/\W+/g, '-')}.jpg`), type: 'jpeg', quality: 70, fullPage: true }).catch(() => null);
  }
}
function watch(page, who) {
  page.on('console', (m) => m.type() === 'error' && report.consoleErrors.push({ who, url: page.url(), text: m.text().slice(0, 300) }));
  page.on('pageerror', (e) => report.consoleErrors.push({ who, url: page.url(), text: String(e).slice(0, 300) }));
}
async function register(browser, name, email, next) {
  const ctx = await browser.newContext(desktop);
  const p = await ctx.newPage();
  watch(p, name);
  await p.goto(BASE + `/register${next ? `?next=${next}` : ''}`, { waitUntil: 'networkidle' });
  await p.getByLabel('Full name').fill(name);
  await p.getByLabel('Email').fill(email);
  await p.getByLabel('Password').fill('a long passphrase for tests');
  await p.getByRole('button', { name: 'Create account' }).click();
  await p.waitForURL(next ? `**${next}` : '**/dashboard');
  return p;
}

const openDetails = (page, re) => page.locator('details', { has: page.locator('summary', { hasText: re }) }).evaluate((el) => { el.open = true; });
const browser = await chromium.launch();
let fp, ceo, fin, code, runId, cohortUrl;

await step('facilitator sets a team assignment with roles and individual marks', async () => {
  fp = await register(browser, 'Pia Portfolio', `pia.${stamp}@example.test`, '/teach');
  current = fp;
  await fp.getByLabel('Name of the teaching workspace').fill('E2E Portfolio School');
  await fp.getByRole('button', { name: 'Create workspace' }).click();
  await fp.getByLabel('Cohort name').waitFor();
  await fp.getByLabel('Cohort name').fill('Portfolio group E2E');
  await fp.getByRole('button', { name: 'Create cohort' }).click();
  const note = await fp.getByText(/Join code: [A-Z0-9]{8}/).textContent({ timeout: 15000 });
  code = note.match(/[A-Z0-9]{8}/)[0];
  await fp.getByRole('link', { name: 'Portfolio group E2E' }).click();
  await fp.waitForURL('**/teach/cohorts/**');
  cohortUrl = fp.url();
  await fp.getByLabel(/Team names/).fill('Orion');
  await fp.getByRole('button', { name: 'Add teams' }).click();
  await fp.getByText(/Teams \(Orion\)/).waitFor();
  await fp.getByLabel('Scenario').selectOption('capstone-kestrel');
  await fp.getByLabel('Mode').selectOption('team');
  await fp.getByRole('button', { name: 'Create assignment' }).click();
  await fp.getByText('Assignment created').waitFor();
  ceo = await register(browser, 'Cleo Chief', `cleo.${stamp}@example.test`);
  fin = await register(browser, 'Finn Finance', `finn.${stamp}@example.test`);
  for (const p of [ceo, fin]) {
    current = p;
    await p.getByLabel('Join a cohort with a code').fill(code);
    await p.getByRole('button', { name: 'Join', exact: true }).click();
    await p.getByText('You have joined').waitFor();
  }
  current = fp;
  await fp.reload({ waitUntil: 'networkidle' });
  for (const [who, role] of [['Cleo Chief', 'Chief executive'], ['Finn Finance', 'Finance director']]) {
    const saved = () => fp.waitForResponse((r) => r.url().includes('/teams/members') && r.request().method() === 'PUT');
    let w = saved();
    await fp.getByLabel(`Team for ${who}`).selectOption({ label: 'Orion' });
    if (!(await w).ok()) throw new Error(`Team assignment failed for ${who}`);
    await fp.getByLabel(`Executive role for ${who}`).waitFor();
    w = saved();
    await fp.getByLabel(`Executive role for ${who}`).selectOption({ label: role });
    if (!(await w).ok()) throw new Error(`Role assignment failed for ${who}`);
  }
  await fp.getByRole('link', { name: 'Marking and release' }).click();
  await fp.waitForURL('**/marking');
  await fp.getByLabel(/Individual marks within teams/).check();
  await fp.getByRole('button', { name: 'Save policy' }).click();
  await fp.getByText('Marking policy saved.').waitFor();
});

await step('finance director changes the dividend; the chief executive plays to the end', async () => {
  current = fin;
  await fin.reload({ waitUntil: 'networkidle' });
  await fin.getByRole('button', { name: 'Start', exact: true }).click();
  await fin.waitForURL('**/runs/**');
  runId = fin.url().split('/runs/')[1].split(/[/?#]/)[0];
  await fin.getByRole('tab', { name: /^Functions/ }).click();
  await fin.getByRole('tab', { name: 'Finance', exact: true }).click();
  const div = fin.getByLabel('Dividend');
  await div.fill('15000');
  await div.blur();
  await fin.getByText('✓ Draft saved').waitFor({ timeout: 15000 });
  // Before the run ends the reflection is closed, but the record is visible.
  await fin.goto(`${BASE}/runs/${runId}/reflection`, { waitUntil: 'networkidle' });
  await fin.getByText('Your reflection opens when the run has finished.').waitFor();
  current = ceo;
  await ceo.goto(`${BASE}/runs/${runId}`, { waitUntil: 'networkidle' });
  await ceo.evaluate(async (id) => {
    for (;;) {
      const g = await (await fetch(`/api/runs/${id}`)).json();
      if (g.run.status !== 'active') return;
      const p = g.run.currentPeriod + 1;
      const r = await fetch(`/api/runs/${id}/periods`, { method: 'POST', headers: { 'content-type': 'application/json', 'idempotency-key': `e2e-${id}-${p}` }, body: JSON.stringify({ period: p, decisions: g.draft, register: [] }) });
      if (!r.ok) throw new Error(`period ${p}: ${r.status} ${await r.text()}`);
    }
  }, runId);
});

await step('finance director sees their record and submits a reflection', async () => {
  current = fin;
  await fin.goto(`${BASE}/runs/${runId}/debrief`, { waitUntil: 'networkidle' });
  await fin.getByRole('link', { name: 'Open your contribution' }).click();
  await fin.waitForURL('**/reflection');
  const rec = await fin.getByRole('table', { name: /Your recorded changes/ }).innerText();
  if (!/Q1\s+Finance/.test(rec)) throw new Error(`Record unexpected: ${rec}`);
  await fin.getByLabel('Your contribution').fill('REFL-E2E: I proposed holding the dividend at £15,000 in Q1 to protect cash for the plant upgrade.');
  await fin.getByLabel('What you learned and would do differently').fill('Model the covenant before committing to a payout.');
  await fin.getByRole('button', { name: 'Save reflection' }).click();
  await fin.getByText('Reflection saved.').waitFor();
  await fin.getByRole('button', { name: 'Submit…' }).click();
  await fin.getByRole('button', { name: 'Submit reflection' }).click();
  await fin.getByText(/it can no longer change/).waitFor();
  await shot(fin, '01-reflection-submitted', true);
  await axe(fin, 'reflection');
});

await step('marker reads the evidence, records team and individual marks, and releases', async () => {
  current = fp;
  await fp.goto(cohortUrl, { waitUntil: 'networkidle' });
  await fp.getByRole('link', { name: 'Marking and release' }).click();
  await fp.waitForURL('**/marking');
  await openDetails(fp, /^Finn Finance \(Finance director\)/);
  await fp.getByText('REFL-E2E').waitFor();
  await fp.getByLabel('Mark (0–100)').fill('64');
  await fp.getByRole('button', { name: 'Record first mark' }).click();
  await fp.getByText('First mark recorded.').waitFor();
  await fp.getByText('Needs an agreed mark').waitFor();
  await fp.getByLabel('Mark (0–100)').fill('64');
  await fp.getByLabel('Feedback to the participant').fill('Coherent board; cash management was the weak point.');
  await fp.getByRole('button', { name: 'Record agreed mark' }).click();
  await fp.getByText('Agreed mark recorded.').waitFor();
  await openDetails(fp, /^Finn Finance \(Finance director\)/);
  const finMark = fp.getByLabel('Individual mark for Finn Finance');
  await finMark.waitFor();
  await finMark.fill('68');
  await fp.getByText('Rationale, citing the contribution evidence (required)').waitFor();
  await shot(fp, '02-marking-evidence', true);
  await axe(fp, 'marking-portfolio');
  await fp.getByLabel('Rationale, citing the contribution evidence (required)').fill('Finance decisions and reflection show ownership of cash policy (Q1 record).');
  await fp.getByRole('group', { name: 'Individual mark for Finn Finance' }).getByRole('button', { name: 'Record individual mark' }).click();
  await fp.getByText('Individual mark for Finn Finance recorded.').waitFor();
  await openDetails(fp, /^Cleo Chief \(Chief executive\)/);
  await fp.getByLabel('Individual mark for Cleo Chief').waitFor();
  await fp.getByRole('group', { name: 'Individual mark for Cleo Chief' }).getByRole('button', { name: 'Record individual mark' }).click();
  await fp.getByText('Individual mark for Cleo Chief recorded.').waitFor();
  await fp.reload({ waitUntil: 'networkidle' });
  await fp.getByText(/^Finn Finance \(Finance director\).*individual 68$/).waitFor();
  await fp.getByText(/^Cleo Chief \(Chief executive\).*individual 64$/).waitFor();
  await fp.getByRole('button', { name: 'Release 1 of 1 marks' }).click();
  await fp.getByRole('button', { name: 'Release marks' }).click();
  await fp.getByText('Released 1 mark.').waitFor();
});

await step("each member's debrief shows their own mark and the team's", async () => {
  for (const [p, mine] of [[fin, '68'], [ceo, '64']]) {
    current = p;
    await p.goto(`${BASE}/runs/${runId}/debrief`, { waitUntil: 'networkidle' });
    const panel = await p.locator('section[aria-labelledby="official-mark-h"]').innerText();
    if (!panel.includes(`${mine} / 100`) || !/team’s agreed mark:\s*64 \/ 100/.test(panel)) throw new Error(`Mark panel unexpected: ${panel}`);
  }
  current = fin;
  await shot(fin, '03-individual-mark');
  await axe(fin, 'debrief-individual');
});

await browser.close();
report.finishedAt = new Date().toISOString();
fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 2));
log(`steps ${report.steps.filter((s) => s.ok).length}/${report.steps.length}, console errors ${report.consoleErrors.length}`);
if (report.consoleErrors.length) log('console', report.consoleErrors);
process.exit(report.failures.length || report.consoleErrors.length ? 1 : 0);
