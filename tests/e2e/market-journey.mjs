/**
 * Shared-market journey against a running PRAXIS server.
 *
 *   BASE_URL=http://localhost:3100 node tests/e2e/market-journey.mjs
 *
 * A facilitator creates a cohort, two teams and a shared-market capstone
 * assignment. Two participants (one per team) start their runs. Team Aurora
 * commits quarter 1 and waits; Team Borealis commits and the round clears for
 * both (Aurora's page updates without a reload). In quarter 2 only Aurora
 * commits; the facilitator closes the round. Checks: rival offers and the
 * round record never appear in participant pages, axe-core on the market
 * views, no console errors. Writes screenshots and a JSON report to
 * docs/evidence/market/.
 */
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const AXE = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
const BASE = process.env.BASE_URL ?? 'http://localhost:3100';
const OUT = path.resolve(process.env.E2E_OUT ?? 'docs/evidence/market');
fs.mkdirSync(OUT, { recursive: true });
const report = { base: BASE, startedAt: new Date().toISOString(), steps: [], axe: [], consoleErrors: [], failures: [], leaks: [] };
const stamp = Date.now().toString(36);
const log = (...a) => console.log('[market]', ...a);
const desktop = { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, reducedMotion: 'reduce' };

async function settle(page) {
  await page.waitForLoadState('networkidle');
}
async function shot(page, name, full = false) {
  await settle(page);
  await page.screenshot({ path: path.join(OUT, `${name}.jpg`), type: 'jpeg', quality: 74, fullPage: full });
}
async function axe(page, name) {
  await settle(page);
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
const HIDDEN = ['trueCost', 'trueQuarters', 'trueProgress', 'reportingBias', 'rivalSales', '"offers"', 'potentialScale', 'shareFactor'];
async function checkLeaks(page, label) {
  const html = await page.content();
  for (const h of HIDDEN) if (html.includes(h)) report.leaks.push({ label, marker: h });
  if (/"seed":\d/.test(html)) report.leaks.push({ label, marker: 'seed' });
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
async function commit(p) {
  await p.getByRole('button', { name: /^Review and commit/ }).click();
  await p.getByRole('button', { name: 'Commit quarter' }).click();
  await p.getByRole('button', { name: 'Commit quarter' }).waitFor({ state: 'detached', timeout: 30000 });
}

const browser = await chromium.launch();
let fp, pa, pb, cohortUrl, code;

await step('facilitator sets up a shared-market assignment with two teams', async () => {
  fp = await register(browser, 'Morgan Facilitator', `morgan.${stamp}@example.test`, '/teach');
  current = fp;
  await fp.getByLabel('Name of the teaching workspace').fill('E2E Strategy School');
  await fp.getByRole('button', { name: 'Create workspace' }).click();
  await fp.getByLabel('Cohort name').waitFor();
  await fp.getByLabel('Cohort name').fill('Capstone market E2E');
  await fp.getByRole('button', { name: 'Create cohort' }).click();
  const note = await fp.getByText(/Join code: [A-Z0-9]{8}/).textContent({ timeout: 15000 });
  code = note.match(/[A-Z0-9]{8}/)[0];
  await fp.getByRole('link', { name: 'Capstone market E2E' }).click();
  await fp.waitForURL('**/teach/cohorts/**');
  cohortUrl = fp.url();
  await fp.getByLabel(/Team names/).fill('Aurora, Borealis');
  await fp.getByRole('button', { name: 'Add teams' }).click();
  await fp.getByText(/Teams \(Aurora, Borealis\)/).waitFor();
  await fp.getByLabel('Scenario').selectOption('capstone-kestrel');
  await fp.getByLabel('Mode').selectOption('market');
  await fp.getByText(/Each team runs its own enterprise in one market/).waitFor();
  await fp.getByLabel('Seed (optional)').fill('5150');
  await fp.getByRole('button', { name: 'Create assignment' }).click();
  await fp.getByText('Assignment created').waitFor();
  await fp.getByText(/Shared market · no team has started yet/).waitFor();
});

await step('two participants join and are placed in teams', async () => {
  pa = await register(browser, 'Ari Aurora', `ari.${stamp}@example.test`);
  pb = await register(browser, 'Bo Borealis', `bo.${stamp}@example.test`);
  for (const p of [pa, pb]) {
    current = p;
    await p.getByLabel('Join a cohort with a code').fill(code);
    await p.getByRole('button', { name: 'Join', exact: true }).click();
    await p.getByText('You have joined').waitFor();
  }
  current = fp;
  await fp.reload({ waitUntil: 'networkidle' });
  await fp.getByLabel('Team for Ari Aurora').selectOption({ label: 'Aurora' });
  await fp.waitForLoadState('networkidle');
  await fp.getByLabel('Team for Bo Borealis').selectOption({ label: 'Borealis' });
  await fp.waitForLoadState('networkidle');
  await shot(fp, '01-facilitator-setup', true);
});

await step('both teams start; the command centre shows the shared market', async () => {
  for (const p of [pa, pb]) {
    current = p;
    await p.reload({ waitUntil: 'networkidle' });
    await p.getByRole('button', { name: 'Start', exact: true }).click();
    await p.waitForURL('**/runs/**');
    await p.getByRole('tab', { name: /Boardroom/ }).click();
    await p.getByRole('radio', { name: p === pa ? /Cost leadership/ : /Differentiation/ }).check();
    await p.waitForTimeout(1500); // draft autosave
  }
  current = pa;
  await pa.getByRole('tab', { name: /^Situation/ }).click();
  await pa.getByRole('heading', { name: 'Shared market' }).waitFor();
  await shot(pa, '02-market-forming');
  await axe(pa, 'market-forming');
  await checkLeaks(pa, 'forming');
});

await step('Aurora commits quarter 1 and waits for Borealis', async () => {
  current = pa;
  await commit(pa);
  await pa.getByText(/Waiting for the other teams: 1 of 2 have committed/).waitFor();
  await shot(pa, '03-waiting');
  await axe(pa, 'waiting');
  await checkLeaks(pa, 'waiting');
});

await step('Borealis commits; the round clears for both without a reload', async () => {
  current = pb;
  await commit(pb);
  await pb.locator('#reveal-h').waitFor({ timeout: 30000 });
  current = pa;
  await pa.locator('#reveal-h').waitFor({ timeout: 20000 });
  await pa.getByRole('tab', { name: /^Situation/ }).click();
  const row = pa.getByRole('row', { name: /Borealis/ });
  await row.waitFor();
  const text = await row.innerText();
  if (!/£|%/.test(text)) throw new Error(`Rival row has no price or share: ${text}`);
  await shot(pa, '04-cleared', true);
  await axe(pa, 'cleared');
  await checkLeaks(pa, 'cleared-a');
  await checkLeaks(pb, 'cleared-b');
});

await step('quarter 2: facilitator closes the round for a team that has not committed', async () => {
  current = pa;
  await commit(pa);
  await pa.getByText(/Waiting for the other teams: 1 of 2/).waitFor();
  current = fp;
  await fp.goto(cohortUrl, { waitUntil: 'networkidle' });
  await fp.getByText(/Quarter 2: 1 of 2 teams committed/).waitFor();
  await fp.getByRole('button', { name: 'Close round 2' }).click();
  await shot(fp, '05-close-round-confirm');
  await axe(fp, 'teach-market');
  await fp.getByRole('button', { name: 'Close the round now' }).click();
  await fp.getByText(/Quarter 2 cleared\. Submitted the saved draft for: Borealis/).waitFor();
  current = pa;
  await pa.waitForFunction(() => /Q2|quarter 2/i.test(document.querySelector('#reveal-h')?.textContent ?? ''), null, { timeout: 20000 });
  current = pb;
  await pb.reload({ waitUntil: 'networkidle' });
  await pb.getByText(/Deciding (Q3|quarter 3)/i).first().waitFor();
  await shot(pb, '06-borealis-after-close');
});

await browser.close();
report.finishedAt = new Date().toISOString();
fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 2));
log(`steps ${report.steps.filter((s) => s.ok).length}/${report.steps.length}, leaks ${report.leaks.length}, console errors ${report.consoleErrors.length}`);
if (report.leaks.length) log('leaks', report.leaks);
if (report.consoleErrors.length) log('console', report.consoleErrors);
process.exit(report.failures.length || report.leaks.length || report.consoleErrors.length ? 1 : 0);
