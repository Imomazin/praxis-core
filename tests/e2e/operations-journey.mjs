/**
 * Saved Operations run against a running PRAXIS server.
 *
 *   BASE_URL=http://localhost:3100 node tests/e2e/operations-journey.mjs
 *
 * The lab page offers both the saved runs and the formative lab. A participant
 * registers, starts a saved Riverbend run and previews a plan on the server.
 * They record their reasoning and commit every week to the end, then open the
 * debrief and run an open-loop branch. Checks: axe-core WCAG 2.2 A/AA on every
 * view, no console errors, and no horizontal overflow at 390px. Screenshots
 * and a JSON report go to docs/evidence/operations/.
 */
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const AXE = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
const BASE = process.env.BASE_URL ?? 'http://localhost:3100';
const OUT = path.resolve(process.env.E2E_OUT ?? 'docs/evidence/operations');
fs.mkdirSync(OUT, { recursive: true });
const report = { base: BASE, startedAt: new Date().toISOString(), steps: [], axe: [], consoleErrors: [], failures: [], leaks: [] };
const stamp = Date.now().toString(36);
const log = (...a) => console.log('[operations]', ...a);

async function settle(page) {
  await page.waitForLoadState('networkidle');
  await page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect?.getTiming().iterations !== Infinity).map((a) => a.finished.catch(() => null))));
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
    return res.violations.map((v) => ({ id: v.id, impact: v.impact, help: v.help, nodes: v.nodes.length, detail: v.nodes.slice(0, 4).map((n) => { const d = n.any?.[0]?.data; return d && d.contrastRatio ? `${d.fgColor} on ${d.bgColor} = ${d.contrastRatio} :: ${n.html.slice(0, 110)}` : n.html.slice(0, 140); }) }));
  });
  report.axe.push({ page: name, violations: r });
  log(`axe ${name}: ${r.length} violation type(s)`, r.map((v) => `${v.id}(${v.nodes})`).join(' '));
  if (r.some((v) => v.impact === 'serious' || v.impact === 'critical')) throw new Error(`axe serious/critical on ${name}: ${JSON.stringify(r)}`);
}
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
    await page.screenshot({ path: path.join(OUT, `fail-${name.replace(/\W+/g, '-')}.jpg`), type: 'jpeg', quality: 70, fullPage: true }).catch(() => null);
    log('visible text:', (await page.locator('main').innerText().catch(() => '')).slice(0, 600).replace(/\n+/g, ' | '));
  }
}
const HIDDEN = ['trueCost', 'trueQuarters', 'trueProgress', 'reportingBias', 'progressLog', 'costUncertainty', 'strategicFit', 'service and returns centre', 'neighbouring plant'];
async function checkLeaks(page, label) {
  const html = await page.content();
  for (const h of HIDDEN) if (html.includes(h)) report.leaks.push({ label, marker: h });
  if (/"seed":\d/.test(html)) report.leaks.push({ label, marker: 'seed' });
}

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, reducedMotion: 'reduce' });
const page = await ctx.newPage();
let expect404 = false;
page.on('console', (m) => m.type() === 'error' && !(expect404 && m.text().includes('status of 404')) && report.consoleErrors.push({ url: page.url(), text: m.text().slice(0, 300) }));

await step('lab page offers saved runs and the formative lab', async () => {
  await page.goto(BASE + '/labs/operations', { waitUntil: 'networkidle' });
  await page.getByRole('heading', { name: 'Saved runs, cohorts and debriefs' }).waitFor();
  for (const n of ['Riverbend Components', 'Savana Cold Chain', 'Nordwind Drives']) await page.getByRole('link', { name: n }).first().waitFor();
  await page.getByRole('heading', { name: 'Practise without an account' }).waitFor();
  await shot(page, '01-lab', true);
  await axe(page, 'lab');
});

await step('register and start a saved run', async () => {
  await page.goto(BASE + '/register?next=/scenarios/operations-riverbend', { waitUntil: 'networkidle' });
  await page.getByLabel('Full name').fill('Olu Operations');
  await page.getByLabel('Email').fill(`olu.${stamp}@example.test`);
  await page.getByLabel('Password').fill('a long operations passphrase');
  await page.getByRole('button', { name: 'Create account' }).click();
  await page.waitForURL(/scenarios\/operations-riverbend/);
  await page.getByRole('button', { name: 'Start a saved practice run' }).click();
  await page.waitForURL(/\/runs\//);
  await page.getByRole('heading', { name: 'Riverbend Components', level: 1 }).waitFor();
  report.runUrl = page.url();
});

await step('plan week 1: adjust, preview on the server, record reasoning', async () => {
  await page.getByLabel('Standard purchase order').fill('560');
  await page.getByLabel('Secondary supplier share').fill('0.4');
  await page.getByRole('button', { name: 'Preview this plan held to the end' }).click();
  await page.getByRole('region', { name: 'Preview result' }).waitFor();
  await shot(page, '02-decide', true);
  await axe(page, 'decide');
  await page.getByRole('tab', { name: 'Reasoning' }).click();
  await page.getByLabel('Rationale').fill('Shift part of the volume to the nearer supplier before the freight disruption window, accepting a higher unit price.');
  await page.getByLabel('Assumptions (one per line)').fill('The primary lane is disrupted in weeks 5 to 8');
  await axe(page, 'reasoning');
  await page.getByText('Draft saved').waitFor({ timeout: 10000 });
});

async function commitWeek(n) {
  await page.getByRole('button', { name: `Review and commit week ${n}` }).click();
  await page.getByRole('button', { name: `Commit week ${n}` }).click();
  const total = 12;
  if (n < total) await page.getByText(`Deciding week ${n + 1} of ${total}`).waitFor();
  else await page.getByText('Run complete').waitFor();
}

await step('commit week 1 and read the network and weekly record', async () => {
  await commitWeek(1);
  await page.getByRole('tab', { name: 'Supply network' }).waitFor();
  await page.getByRole('heading', { name: 'What happened in week 1' }).waitFor();
  await shot(page, '03-network', true);
  await axe(page, 'network');
  await page.getByRole('tab', { name: /Weekly record/ }).click();
  await page.getByRole('table', { name: /Weekly operating record/ }).waitFor();
  await shot(page, '04-weeks', true);
  await axe(page, 'weeks');
});

await step('commit every remaining week', async () => {
  for (let n = 2; n <= 12; n++) {
    await page.getByRole('tab', { name: /Decide week/ }).click();
    await commitWeek(n);
  }
  await page.getByRole('tab', { name: 'Final position' }).click();
  await page.getByRole('link', { name: 'Open the debrief' }).waitFor();
  await shot(page, '05-complete');
});

await step('debrief: outcomes, paired worlds, assessment and a branch', async () => {
  await page.getByRole('link', { name: 'Open the debrief' }).click();
  await page.getByRole('heading', { name: 'Policy or luck?' }).waitFor();
  await page.getByRole('heading', { name: /Your decisions in \d+ other worlds/ }).waitFor();
  await axe(page, 'debrief');
  await page.getByLabel('Week to change').selectOption('5');
  await page.getByLabel('Express order').fill('200');
  await page.getByRole('button', { name: 'Replay with this change' }).click();
  await page.getByRole('table', { name: /Original run against the branch/ }).waitFor();
  await shot(page, '06-debrief', true);
  await axe(page, 'debrief-branch');
});

await step('mobile layout (390px) has no horizontal overflow', async () => {
  const m = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, reducedMotion: 'reduce', storageState: await ctx.storageState() });
  const mp = await m.newPage();
  for (const [url, name] of [[BASE + '/labs/operations', 'lab'], [report.runUrl, 'run'], [report.runUrl + '/debrief', 'debrief']]) {
    await mp.goto(url, { waitUntil: 'networkidle' });
    const over = await mp.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    if (over > 1) throw new Error(`${name} overflows by ${over}px`);
    await shot(mp, `07-mobile-${name}`);
  }
  await m.close();
});

await browser.close();
if (report.consoleErrors.length) report.failures.push('console errors');
report.finishedAt = new Date().toISOString();
fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 2));
log(`${report.steps.filter((s) => s.ok).length}/${report.steps.length} steps passed; console errors ${report.consoleErrors.length}`);
if (report.failures.length) {
  log('FAILURES:', report.failures.join('; '));
  process.exit(1);
}
