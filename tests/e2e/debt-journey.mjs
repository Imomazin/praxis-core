/**
 * Debt maturities and board budget journey (G-05) against a running PRAXIS server.
 *
 *   BASE_URL=http://localhost:3101 node tests/e2e/debt-journey.mjs
 *
 * A participant starts a Halden Advisory practice run (scenario version 2,
 * which has two term facilities). In the Finance decisions they see the
 * maturity ladder, set a quarterly budget and commit; the statements tab then
 * shows budget against actual, with the EBITDA variance reconciled. Before
 * quarter 3 the ladder warns that Facility A falls due; they refinance with a
 * new draw, and after the quarter the notice and the new tranche appear.
 * Checks: axe on the finance decisions and the variance, no console errors.
 * Writes screenshots and a JSON report to docs/evidence/debt/.
 */
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const AXE = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
const BASE = process.env.BASE_URL ?? 'http://localhost:3100';
const OUT = path.resolve(process.env.E2E_OUT ?? 'docs/evidence/debt');
fs.mkdirSync(OUT, { recursive: true });
const report = { base: BASE, startedAt: new Date().toISOString(), steps: [], axe: [], consoleErrors: [], failures: [] };
const stamp = Date.now().toString(36);
const log = (...a) => console.log('[debt]', ...a);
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

async function commitPeriod(page) {
  await page.getByRole('button', { name: /^Commit decisions for/ }).click();
  await page.getByRole('button', { name: /^Confirm and run/ }).click();
  await page.getByRole('button', { name: /^Commit decisions for/ }).or(page.getByRole('link', { name: 'Open the debrief' })).first().waitFor({ timeout: 30000 });
  await page.waitForLoadState('networkidle');
}
async function openFinance(page) {
  await page.getByRole('tab', { name: /^Decide/ }).click();
  await page.getByRole('tab', { name: 'Finance', exact: true }).click();
}

const browser = await chromium.launch();
let p;

await step('participant starts a Halden practice run and sees the maturity ladder', async () => {
  p = await register(browser, 'Dana Debt', `dana.${stamp}@example.test`);
  current = p;
  const r = await p.request.post(BASE + '/api/runs', { data: { scenarioKey: 'core-halden', difficulty: 'intermediate' } });
  if (r.status() !== 201 && r.status() !== 200) throw new Error(`start run: ${r.status()} ${await r.text()}`);
  const { id } = await r.json();
  await p.goto(BASE + `/runs/${id}`, { waitUntil: 'networkidle' });
  await openFinance(p);
  const ladder = p.getByRole('region', { name: 'Term debt maturities', exact: true });
  await ladder.getByText('Facility A').waitFor();
  await ladder.getByText('Facility B').waitFor();
  const text = await ladder.innerText();
  if (!/€200k/.test(text) || !/€400k/.test(text)) throw new Error(`ladder amounts: ${text}`);
  report.ladderAtStart = text;
});

await step('sets a budget for quarter 1 and commits', async () => {
  await p.getByRole('checkbox', { name: 'Set a budget for this quarter' }).check();
  await p.getByLabel(/^Budgeted revenue/).fill('4000000');
  await p.getByLabel(/^Budgeted EBITDA/).fill('500000');
  await p.getByLabel(/^Budgeted closing cash/).fill('1300000');
  await p.getByText(/Implies operating costs of €3\.50m/).waitFor();
  await shot(p, 'finance-decisions-budget', true);
  await axe(p, 'finance-decisions');
  await p.waitForTimeout(1600);
  await commitPeriod(p);
});

await step('statements show budget against actual, with the EBITDA variance reconciled', async () => {
  await p.getByRole('tab', { name: /^Statements/ }).click();
  await p.getByRole('heading', { name: /^Budget against actual/ }).waitFor();
  const table = await p.getByRole('region', { name: 'Budget against actual', exact: true }).innerText();
  if (!/€4,000,000/.test(table) || !/€3,500,000/.test(table) || !/(Favourable|Adverse)/.test(table)) throw new Error(`variance table: ${table}`);
  await p.getByText(/EBITDA variance .* = revenue variance .* − operating cost variance/).waitFor();
  report.varianceTable = table;
  await shot(p, 'budget-variance', true);
  await axe(p, 'budget-variance');
});

await step('before quarter 3 the ladder warns of the maturity; a new draw refinances it', async () => {
  await p.getByRole('tab', { name: /^Decide/ }).click();
  await commitPeriod(p);
  await openFinance(p);
  await p.getByText(/€200k falls due in/).waitFor();
  await p.getByLabel(/^Term debt change/).fill('200000');
  await shot(p, 'maturity-warning', true);
  await p.waitForTimeout(1600);
  await commitPeriod(p);
  await p.getByText('Term debt matured').first().waitFor();
  await openFinance(p);
  const ladder = p.getByRole('region', { name: 'Term debt maturities', exact: true });
  await ladder.getByText(/^Drawn /).waitFor();
  const text = await ladder.innerText();
  if (/Facility A/.test(text)) throw new Error(`Facility A still outstanding: ${text}`);
  if (!/after the simulation ends/.test(text)) throw new Error(`new tranche should mature after the horizon: ${text}`);
  report.ladderAfterRefinance = text;
  await shot(p, 'ladder-after-refinance', true);
});

await step('no console errors', async () => {
  if (report.consoleErrors.length) throw new Error(JSON.stringify(report.consoleErrors.slice(0, 5)));
});

await browser.close();
report.finishedAt = new Date().toISOString();
fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 2));
log(`${report.steps.filter((s) => s.ok).length}/${report.steps.length} steps passed`);
process.exit(report.failures.length ? 1 : 0);
