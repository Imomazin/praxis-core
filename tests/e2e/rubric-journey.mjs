/**
 * Rubric marking journey against a running PRAXIS server.
 *
 *   BASE_URL=http://localhost:3100 node tests/e2e/rubric-journey.mjs
 *
 * An administrator starts a rubric from the capstone template, sees the editor
 * refuse weights that do not total 100, fixes them and saves. A participant
 * plays a PI run to the end. The marker scores each criterion; the weighted
 * mark is previewed and computed by the server. After the agreed mark and
 * release, the participant's debrief shows the criterion and learning-outcome
 * breakdown and the marking page shows outcome attainment. Checks: axe,
 * console. Writes screenshots to docs/evidence/rubric/.
 */
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const AXE = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
const BASE = process.env.BASE_URL ?? 'http://localhost:3100';
const OUT = path.resolve(process.env.E2E_OUT ?? 'docs/evidence/rubric');
fs.mkdirSync(OUT, { recursive: true });
const report = { base: BASE, startedAt: new Date().toISOString(), steps: [], axe: [], consoleErrors: [], failures: [] };
const stamp = Date.now().toString(36);
const log = (...a) => console.log('[rubric]', ...a);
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

const browser = await chromium.launch();
let fp, pp, cohortUrl, runId;
const SCORES = { 'Enterprise performance': '45', 'Strategic reasoning and execution': '70', 'Financial literacy': '60', 'Response to uncertainty': '62', 'Ethical judgement and stakeholders': '81', 'Board defence and reflection': '55' };

await step('administrator builds a rubric from the template; weights must total 100', async () => {
  fp = await register(browser, 'Rhea Rubric', `rhea.${stamp}@example.test`, '/teach');
  current = fp;
  await fp.getByLabel('Name of the teaching workspace').fill('E2E Rubric School');
  await fp.getByRole('button', { name: 'Create workspace' }).click();
  await fp.getByLabel('Cohort name').waitFor();
  await fp.getByLabel('Cohort name').fill('Rubric group E2E');
  await fp.getByRole('button', { name: 'Create cohort' }).click();
  const note = await fp.getByText(/Join code: [A-Z0-9]{8}/).textContent({ timeout: 15000 });
  globalThis.code = note.match(/[A-Z0-9]{8}/)[0];
  await fp.getByRole('link', { name: 'Rubric group E2E' }).click();
  await fp.waitForURL('**/teach/cohorts/**');
  cohortUrl = fp.url();
  await fp.getByLabel('Scenario').selectOption('pi-northbridge');
  await fp.getByLabel('Seed (optional)').fill('2026');
  await fp.getByRole('button', { name: 'Create assignment' }).click();
  await fp.getByText('Assignment created').waitFor();
  await fp.getByRole('link', { name: 'Marking and release' }).click();
  await fp.waitForURL('**/marking');
  await fp.getByRole('button', { name: 'Start from the capstone template' }).click();
  const weight = fp.getByLabel('Weight %').first();
  await weight.fill('25');
  await fp.getByText('Criterion weights must add up to 100 (they add up to 110).').waitFor();
  if (!(await fp.getByRole('button', { name: 'Save rubric' }).isDisabled())) throw new Error('Save allowed with weights of 110');
  await shot(fp, '01-rubric-editor-invalid', true);
  await axe(fp, 'rubric-editor');
  await weight.fill('15');
  await fp.getByText('The rubric is complete.').waitFor();
  await fp.getByLabel('Outcome').first().fill('Formulate and execute a competitive strategy using strategic analysis.');
  await fp.getByRole('button', { name: 'Save rubric' }).click();
  await fp.getByText('Rubric saved.').waitFor();
});

await step('participant plays a PI run to the end', async () => {
  pp = await register(browser, 'Uma Learner', `uma.${stamp}@example.test`);
  current = pp;
  await pp.getByLabel('Join a cohort with a code').fill(globalThis.code);
  await pp.getByRole('button', { name: 'Join', exact: true }).click();
  await pp.getByText('You have joined').waitFor();
  await pp.reload({ waitUntil: 'networkidle' });
  await pp.getByRole('button', { name: 'Start', exact: true }).click();
  await pp.waitForURL('**/runs/**');
  runId = pp.url().split('/runs/')[1].split(/[/?#]/)[0];
  await pp.evaluate(async (id) => {
    for (;;) {
      const g = await (await fetch(`/api/runs/${id}`)).json();
      if (g.run.status !== 'active') return;
      const p = g.run.currentPeriod + 1;
      const r = await fetch(`/api/runs/${id}/periods`, { method: 'POST', headers: { 'content-type': 'application/json', 'idempotency-key': `e2e-${id}-${p}` }, body: JSON.stringify({ period: p, decisions: g.draft, register: [] }) });
      if (!r.ok) throw new Error(`period ${p}: ${r.status} ${await r.text()}`);
    }
  }, runId);
});

await step('marker scores each criterion; the weighted mark is computed; agreed and released', async () => {
  current = fp;
  await fp.goto(cohortUrl, { waitUntil: 'networkidle' });
  await fp.getByRole('link', { name: 'Marking and release' }).click();
  await fp.waitForURL('**/marking');
  if ((await fp.getByLabel('Mark (0–100)').count()) !== 0) throw new Error('A single-mark box is offered despite the rubric');
  for (const [k, v] of Object.entries(SCORES)) await fp.getByLabel(new RegExp(`^${k} \\(`)).fill(v);
  // 45×15 + 70×20 + 60×20 + 62×20 + 81×15 + 55×10 = 6280 → 62.8
  await fp.getByText('Weighted mark: 62.8 (Good)').waitFor();
  await shot(fp, '02-criterion-marking', true);
  await axe(fp, 'criterion-marking');
  await fp.getByRole('button', { name: 'Record first mark' }).click();
  await fp.getByText('First mark recorded.').waitFor();
  await fp.getByText('Needs an agreed mark').waitFor();
  if ((await fp.getByRole('button', { name: 'Save rubric' }).count()) !== 0) throw new Error('Rubric still editable after the first mark');
  for (const [k, v] of Object.entries(SCORES)) await fp.getByLabel(new RegExp(`^${k} \\(`)).fill(v);
  await fp.getByLabel('Feedback to the participant').fill('Strong stakeholder reasoning; tighten your financial analysis.');
  await fp.getByRole('button', { name: 'Record agreed mark' }).click();
  await fp.getByText('Agreed mark recorded.').waitFor();
  await fp.getByText(/62\.8 · Rhea Rubric/).waitFor();
  await fp.getByRole('button', { name: 'Release 1 of 1 marks' }).click();
  await fp.getByRole('button', { name: 'Release marks' }).click();
  await fp.getByText('Released 1 mark.').waitFor();
  await fp.reload({ waitUntil: 'networkidle' });
  await fp.getByRole('table', { name: 'Mean agreed attainment per learning outcome' }).waitFor();
  const href = await fp.getByRole('link', { name: 'Download released marks (CSV)' }).getAttribute('href');
  const res = await fp.request.get(new URL(href, BASE).toString());
  const text = await res.text();
  if (res.status() !== 200 || !/attachment; filename="praxis-released-marks-/.test(res.headers()['content-disposition'] ?? '')) throw new Error(`Export failed (${res.status()})`);
  const [head, row] = text.trim().split('\n');
  if (!head.startsWith('"name","email","team","team_role","mark","mark_basis"') || !head.includes('"criterion:finance"') || !head.includes('"outcome:LO2"')) throw new Error(`Export header unexpected: ${head}`);
  if (!row.startsWith('"Uma Learner"') || !row.includes(',62.8,"own run"')) throw new Error(`Export row unexpected: ${row}`);
  fs.writeFileSync(path.join(OUT, 'released-marks-sample.csv'), text.replace(/"[^"]*@example\.test"/g, '"(email removed)"'));
  await shot(fp, '03-outcome-attainment', true);
});

await step('participant sees the mark broken down by criterion and learning outcome', async () => {
  current = pp;
  await pp.goto(`${BASE}/runs/${runId}/debrief`, { waitUntil: 'networkidle' });
  await pp.getByRole('table', { name: 'By criterion' }).waitFor();
  const t = await pp.getByRole('table', { name: 'By learning outcome' }).innerText();
  if (!/LO2[\s\S]*60[\s\S]*Good/.test(t)) throw new Error(`Outcome table unexpected: ${t}`);
  await shot(pp, '04-debrief-breakdown', true);
  await axe(pp, 'debrief-breakdown');
});

await browser.close();
report.finishedAt = new Date().toISOString();
fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 2));
log(`steps ${report.steps.filter((s) => s.ok).length}/${report.steps.length}, console errors ${report.consoleErrors.length}`);
if (report.consoleErrors.length) log('console', report.consoleErrors);
process.exit(report.failures.length || report.consoleErrors.length ? 1 : 0);
