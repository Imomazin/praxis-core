/**
 * Marking and release journey against a running PRAXIS server.
 *
 *   BASE_URL=http://localhost:3100 node tests/e2e/marking-journey.mjs
 *
 * A facilitator (the workspace administrator) sets a PI assignment. A
 * participant plays it to the end (submissions go through the real API from
 * the participant's page) and sees no mark on the debrief. The facilitator
 * opens the marking page, records a first and an agreed mark with feedback,
 * and releases. The participant's debrief then shows the released mark and
 * feedback, and no internal note. Checks: axe on the marking page and the
 * debrief, no console errors. Writes screenshots to docs/evidence/marking/.
 */
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const AXE = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
const BASE = process.env.BASE_URL ?? 'http://localhost:3100';
const OUT = path.resolve(process.env.E2E_OUT ?? 'docs/evidence/marking');
fs.mkdirSync(OUT, { recursive: true });
const report = { base: BASE, startedAt: new Date().toISOString(), steps: [], axe: [], consoleErrors: [], failures: [] };
const stamp = Date.now().toString(36);
const log = (...a) => console.log('[marking]', ...a);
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

await step('facilitator sets an assignment; participant plays it to the end', async () => {
  fp = await register(browser, 'Mira Marker', `mira.${stamp}@example.test`, '/teach');
  current = fp;
  await fp.getByLabel('Name of the teaching workspace').fill('E2E Assessment School');
  await fp.getByRole('button', { name: 'Create workspace' }).click();
  await fp.getByLabel('Cohort name').waitFor();
  await fp.getByLabel('Cohort name').fill('Assessed group E2E');
  await fp.getByRole('button', { name: 'Create cohort' }).click();
  const note = await fp.getByText(/Join code: [A-Z0-9]{8}/).textContent({ timeout: 15000 });
  const code = note.match(/[A-Z0-9]{8}/)[0];
  await fp.getByRole('link', { name: 'Assessed group E2E' }).click();
  await fp.waitForURL('**/teach/cohorts/**');
  cohortUrl = fp.url();
  await fp.getByLabel('Scenario').selectOption('pi-northbridge');
  await fp.getByLabel('Seed (optional)').fill('2024');
  await fp.getByRole('button', { name: 'Create assignment' }).click();
  await fp.getByText('Assignment created').waitFor();

  pp = await register(browser, 'Pax Participant', `pax.${stamp}@example.test`);
  current = pp;
  await pp.getByLabel('Join a cohort with a code').fill(code);
  await pp.getByRole('button', { name: 'Join', exact: true }).click();
  await pp.getByText('You have joined').waitFor();
  await pp.reload({ waitUntil: 'networkidle' });
  await pp.getByRole('button', { name: 'Start', exact: true }).click();
  await pp.waitForURL('**/runs/**');
  runId = pp.url().split('/runs/')[1].split(/[/?#]/)[0];
  const periods = await pp.evaluate(async (id) => {
    let n = 0;
    for (;;) {
      const g = await (await fetch(`/api/runs/${id}`)).json();
      if (g.run.status !== 'active') return n;
      const p = g.run.currentPeriod + 1;
      const r = await fetch(`/api/runs/${id}/periods`, { method: 'POST', headers: { 'content-type': 'application/json', 'idempotency-key': `e2e-${id}-${p}` }, body: JSON.stringify({ period: p, decisions: g.draft, register: [] }) });
      if (!r.ok) throw new Error(`period ${p}: ${r.status} ${await r.text()}`);
      n++;
    }
  }, runId);
  log(`played ${periods} periods`);
  await pp.goto(`${BASE}/runs/${runId}/debrief`, { waitUntil: 'networkidle' });
  await pp.getByRole('heading', { level: 1 }).first().waitFor();
  if (await pp.getByRole('heading', { name: 'Your mark' }).count()) throw new Error('A mark is visible before release');
});

await step('facilitator records first and agreed marks on the marking page', async () => {
  current = fp;
  await fp.goto(cohortUrl, { waitUntil: 'networkidle' });
  await fp.getByRole('link', { name: 'Marking and release' }).click();
  await fp.waitForURL('**/marking');
  await fp.getByRole('heading', { name: /^Marking:/ }).waitFor();
  await fp.getByText('Needs a first mark').waitFor();
  await shot(fp, '01-marking-before', true);
  await axe(fp, 'marking');
  await fp.getByLabel('Mark (0–100)').fill('68');
  await fp.getByLabel('Marker note (internal)').fill('INTERNAL-NOTE-E2E: escalation timing debatable');
  await fp.getByRole('button', { name: 'Record first mark' }).click();
  await fp.getByText('First mark recorded.').waitFor();
  await fp.getByText('Needs an agreed mark').waitFor();
  await fp.getByLabel('Mark (0–100)').fill('70');
  await fp.getByLabel('Feedback to the participant').fill('Honest status reporting throughout. Test the critical assumptions earlier next time.');
  await fp.getByRole('button', { name: 'Record agreed mark' }).click();
  await fp.getByText('Agreed mark recorded.').waitFor();
  await fp.getByText('1 of 1 run have an agreed mark.').waitFor();
});

await step('administrator releases; the participant sees the mark and feedback only', async () => {
  current = fp;
  await fp.getByRole('button', { name: 'Release 1 of 1 marks' }).click();
  await shot(fp, '02-release-confirm');
  await fp.getByRole('button', { name: 'Release marks' }).click();
  await fp.getByText('Released 1 mark.').waitFor();
  await fp.getByText(/Marks can no longer change/).waitFor();
  await shot(fp, '03-marking-released', true);
  await axe(fp, 'marking-released');
  current = pp;
  await pp.goto(`${BASE}/runs/${runId}/debrief`, { waitUntil: 'networkidle' });
  await pp.getByRole('heading', { name: 'Your mark' }).waitFor();
  await pp.getByText('Honest status reporting throughout.').waitFor();
  const html = await pp.content();
  if (html.includes('INTERNAL-NOTE-E2E')) throw new Error('Internal marker note reached the participant');
  await shot(pp, '04-participant-mark');
  await axe(pp, 'debrief-with-mark');
});

await browser.close();
report.finishedAt = new Date().toISOString();
fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 2));
log(`steps ${report.steps.filter((s) => s.ok).length}/${report.steps.length}, console errors ${report.consoleErrors.length}`);
if (report.consoleErrors.length) log('console', report.consoleErrors);
process.exit(report.failures.length || report.consoleErrors.length ? 1 : 0);
