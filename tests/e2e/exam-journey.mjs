/**
 * Individual board examination journey against a running PRAXIS server.
 *
 *   BASE_URL=http://localhost:3100 node tests/e2e/exam-journey.mjs
 *
 * A facilitator enables the board examination on a CORE assignment. A
 * participant plays to the end, opens the examination from the debrief,
 * answers, saves, reloads (answers persist), and submits. No answer key is in
 * the page or API response before release. The facilitator sees the written
 * answers and the suggested objective score on the marking page, marks and
 * releases; the participant then sees worked answers. Checks: axe, console.
 * Writes screenshots to docs/evidence/exam/.
 */
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const AXE = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
const BASE = process.env.BASE_URL ?? 'http://localhost:3100';
const OUT = path.resolve(process.env.E2E_OUT ?? 'docs/evidence/exam');
fs.mkdirSync(OUT, { recursive: true });
const report = { base: BASE, startedAt: new Date().toISOString(), steps: [], axe: [], consoleErrors: [], failures: [] };
const stamp = Date.now().toString(36);
const log = (...a) => console.log('[exam]', ...a);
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
const KEY_MARKERS = ['"tolerance"', '"explanation"', '"keys"', 'markerGuidance'];

await step('facilitator sets a CORE assignment and enables the board examination', async () => {
  fp = await register(browser, 'Eve Examiner', `eve.${stamp}@example.test`, '/teach');
  current = fp;
  await fp.getByLabel('Name of the teaching workspace').fill('E2E Examination School');
  await fp.getByRole('button', { name: 'Create workspace' }).click();
  await fp.getByLabel('Cohort name').waitFor();
  await fp.getByLabel('Cohort name').fill('Examined group E2E');
  await fp.getByRole('button', { name: 'Create cohort' }).click();
  const note = await fp.getByText(/Join code: [A-Z0-9]{8}/).textContent({ timeout: 15000 });
  globalThis.code = note.match(/[A-Z0-9]{8}/)[0];
  await fp.getByRole('link', { name: 'Examined group E2E' }).click();
  await fp.waitForURL('**/teach/cohorts/**');
  cohortUrl = fp.url();
  await fp.getByLabel('Scenario').selectOption('core-kestrel');
  await fp.getByLabel('Seed (optional)').fill('2026');
  await fp.getByRole('button', { name: 'Create assignment' }).click();
  await fp.getByText('Assignment created').waitFor();
  await fp.getByRole('link', { name: 'Marking and release' }).click();
  await fp.waitForURL('**/marking');
  await fp.getByLabel(/Individual board examination/).check();
  await fp.getByRole('button', { name: 'Save policy' }).click();
  await fp.getByText('Marking policy saved.').waitFor();
});

await step('participant plays to the end and opens the examination from the debrief', async () => {
  pp = await register(browser, 'Ola Candidate', `ola.${stamp}@example.test`);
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
  await pp.goto(`${BASE}/runs/${runId}/debrief`, { waitUntil: 'networkidle' });
  await pp.getByRole('link', { name: 'Open the examination' }).click();
  await pp.waitForURL('**/exam');
  await pp.getByRole('heading', { name: 'Question 8' }).waitFor();
  const api = await pp.evaluate(async (id) => (await fetch(`/api/runs/${id}/exam`)).text(), runId);
  const html = await pp.content();
  for (const k of KEY_MARKERS) if (api.includes(k) || html.includes(k)) throw new Error(`Answer key material before release: ${k}`);
  await shot(pp, '01-exam-paper', true);
  await axe(pp, 'exam');
});

await step('participant answers, saves, reloads and submits', async () => {
  current = pp;
  for (const input of await pp.locator('input.input.num').all()) await input.fill('0');
  for (const group of await pp.locator('fieldset fieldset').all()) await group.getByRole('radio').first().check();
  const texts = await pp.locator('textarea').all();
  for (const [i, t] of texts.entries()) await t.fill(`WRITTEN-E2E-${i}: we cut price in Q2 to win volume; the accounts show margin fell faster than volume rose.`);
  await pp.getByRole('button', { name: 'Save answers' }).click();
  await pp.getByText('Answers saved.').waitFor();
  await pp.reload({ waitUntil: 'networkidle' });
  if ((await pp.locator('textarea').first().inputValue()).indexOf('WRITTEN-E2E-0') !== 0) throw new Error('Answers did not persist');
  await pp.getByRole('button', { name: 'Submit…' }).click();
  await pp.getByRole('button', { name: 'Submit to the board' }).click();
  await pp.getByText(/Submitted .*it can no longer change/).waitFor();
  if (!(await pp.locator('textarea').first().isDisabled())) throw new Error('Submitted paper is still editable');
});

await step('facilitator sees the evidence, marks and releases; participant sees worked answers', async () => {
  current = fp;
  await fp.goto(`${cohortUrl}`, { waitUntil: 'networkidle' });
  await fp.getByRole('link', { name: 'Marking and release' }).click();
  await fp.waitForURL('**/marking');
  await fp.getByText(/Ola Candidate: submitted .* objective \d/).click();
  await fp.getByText('WRITTEN-E2E-0').waitFor();
  await shot(fp, '02-marking-evidence', true);
  await axe(fp, 'marking-exam');
  await fp.getByLabel('Mark (0–100)').fill('58');
  await fp.getByRole('button', { name: 'Record first mark' }).click();
  await fp.getByText('First mark recorded.').waitFor();
  await fp.getByText('Needs an agreed mark').waitFor();
  await fp.getByLabel('Mark (0–100)').fill('58');
  await fp.getByLabel('Feedback to the participant').fill('Your written defence was clear; check your ratio arithmetic.');
  await fp.getByRole('button', { name: 'Record agreed mark' }).click();
  await fp.getByText('Agreed mark recorded.').waitFor();
  await fp.getByRole('button', { name: 'Release 1 of 1 marks' }).click();
  await fp.getByRole('button', { name: 'Release marks' }).click();
  await fp.getByText('Released 1 mark.').waitFor();
  current = pp;
  await pp.goto(`${BASE}/runs/${runId}/exam`, { waitUntil: 'networkidle' });
  await pp.getByText(/computed questions answered within tolerance/).waitFor();
  if ((await pp.getByText(/^Answer:/).count()) < 6) throw new Error('Worked answers missing after release');
  await shot(pp, '03-exam-reviewed', true);
  await axe(pp, 'exam-review');
});

await browser.close();
report.finishedAt = new Date().toISOString();
fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 2));
log(`steps ${report.steps.filter((s) => s.ok).length}/${report.steps.length}, console errors ${report.consoleErrors.length}`);
if (report.consoleErrors.length) log('console', report.consoleErrors);
process.exit(report.failures.length || report.consoleErrors.length ? 1 : 0);
