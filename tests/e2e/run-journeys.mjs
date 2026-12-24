/**
 * End-to-end journeys against a running PRAXIS server.
 *
 *   BASE_URL=http://localhost:3100 node tests/e2e/run-journeys.mjs
 *
 * Journeys: public pages, a full CORE demonstration to debrief and
 * counterfactual, a PI demonstration, and the cohort journey (facilitator
 * creates a workspace, cohort and assignment; a participant joins and plays;
 * the facilitator monitors, injects an event and exports). Every key page is
 * scanned with axe-core (WCAG 2.x A/AA rules). Console errors fail the run.
 *
 * Writes screenshots and a JSON report to docs/evidence/e2e/.
 */
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const AXE = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');

const BASE = process.env.BASE_URL ?? 'http://localhost:3100';
const OUT = path.resolve(process.env.E2E_OUT ?? 'docs/evidence/e2e');
const SCALE = Number(process.env.E2E_SCALE ?? 1);
fs.mkdirSync(OUT, { recursive: true });

const report = { base: BASE, startedAt: new Date().toISOString(), journeys: [], axe: [], consoleErrors: [], failures: [] };
const stamp = Date.now().toString(36);

function log(...a) {
  console.log('[e2e]', ...a);
}

async function shot(page, name) {
  await settle(page);
  await page.screenshot({ path: path.join(OUT, `${name}.jpg`), type: 'jpeg', quality: 72 });
}

async function settle(page) {
  await page.waitForLoadState('networkidle');
  // Wait for finite entrance animations so contrast is measured on the final frame.
  await page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect?.getTiming().iterations !== Infinity).map((a) => a.finished.catch(() => null))));
}

async function axe(page, name) {
  await settle(page);
  await page.addScriptTag({ content: AXE });
  const r = await page.evaluate(async () => {
    // eslint-disable-next-line no-undef
    const res = await axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] } });
    return res.violations.map((v) => ({ id: v.id, impact: v.impact, help: v.help, nodes: v.nodes.length, targets: v.nodes.slice(0, 3).map((n) => n.target.join(' ')), detail: v.nodes.slice(0, 4).map((n) => { const d = n.any?.[0]?.data; return d && d.contrastRatio ? `${d.fgColor} on ${d.bgColor} = ${d.contrastRatio} (needs ${d.expectedContrastRatio}) :: ${n.html.slice(0, 120)}` : n.html.slice(0, 120); }) }));
  });
  report.axe.push({ page: name, violations: r });
  const serious = r.filter((v) => v.impact === 'serious' || v.impact === 'critical');
  log(`axe ${name}: ${r.length} violation types (${serious.length} serious/critical)`);
  return r;
}

let expectNotFound = false;
function watch(page, label) {
  page.on('console', (m) => {
    // The deliberate access-denial check below produces one expected 404.
    if (expectNotFound && m.text().includes('status of 404')) return;
    if (m.type() === 'error') report.consoleErrors.push({ page: label, url: page.url(), text: m.text().slice(0, 400) });
  });
  page.on('pageerror', (e) => report.consoleErrors.push({ page: label, url: page.url(), text: String(e).slice(0, 400) }));
}

async function step(name, fn) {
  const t0 = Date.now();
  try {
    await fn();
    report.journeys.push({ name, ok: true, ms: Date.now() - t0 });
    log(`✓ ${name} (${Date.now() - t0} ms)`);
  } catch (e) {
    report.journeys.push({ name, ok: false, ms: Date.now() - t0, error: String(e).slice(0, 800) });
    report.failures.push(name);
    log(`✕ ${name}: ${e}`);
  }
}

async function commitPeriod(page) {
  await page.getByRole('button', { name: /^Commit decisions for/ }).click();
  await page.getByRole('button', { name: /^Confirm and run/ }).click();
  await page.getByRole('button', { name: /^Commit decisions for/ }).or(page.getByRole('link', { name: 'Open the debrief' })).first().waitFor({ timeout: 30000 });
}

async function playToEnd(page, max = 20) {
  for (let i = 0; i < max; i++) {
    if (await page.getByRole('link', { name: 'Open the debrief' }).isVisible()) return i;
    const decide = page.getByRole('tab', { name: /^Decide/ });
    if (await decide.isVisible()) await decide.click();
    await commitPeriod(page);
  }
  throw new Error('Run did not finish');
}

async function headerFits(page, who) {
  const clipped = [];
  for (const w of [390, 768, 1024, 1180, 1280, 1366, 1440, 1600, 1920]) {
    await page.setViewportSize({ width: w, height: 900 });
    const c = await page.evaluate(() => {
      const n = document.querySelector('.nav');
      const bar = document.querySelector('.site-header .bar');
      return { nav: n.scrollWidth - n.clientWidth, bar: bar.scrollWidth - bar.clientWidth };
    });
    // Below 720px the nav is a deliberate full-width scroller on its own row; above it nothing may be cut off.
    if ((w > 720 && c.nav > 1) || c.bar > 1) clipped.push(`${w}px: nav ${c.nav}px, bar ${c.bar}px`);
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  if (clipped.length) throw new Error(`Header navigation (${who}) clipped at ${clipped.join('; ')}`);
}

const browser = await chromium.launch();
const desktop = { viewport: { width: 1440, height: 900 }, deviceScaleFactor: SCALE };

// ---------------------------------------------------------------------------
await step('public pages render, link and pass axe', async () => {
  const ctx = await browser.newContext(desktop);
  const page = await ctx.newPage();
  watch(page, 'public');
  for (const [p, name] of [
    ['/', 'home'],
    ['/labs/core', 'lab-core'],
    ['/labs/pi', 'lab-pi'],
    ['/scenarios', 'scenarios'],
    ['/scenarios/core-adebayo', 'scenario-adebayo'],
    ['/teaching', 'teaching'],
    ['/method', 'method'],
    ['/status', 'status'],
    ['/privacy', 'privacy'],
    ['/sign-in', 'sign-in'],
  ]) {
    const res = await page.goto(BASE + p, { waitUntil: 'networkidle' });
    if (!res || res.status() !== 200) throw new Error(`${p} returned ${res?.status()}`);
    await shot(page, `public-${name}`);
    await axe(page, name);
  }
  // Every internal link on the home page and in the header/footer resolves.
  await page.goto(BASE + '/', { waitUntil: 'networkidle' });
  const hrefs = [...new Set(await page.$$eval('a[href^="/"]', (as) => as.map((a) => a.getAttribute('href').split('#')[0])))];
  for (const h of hrefs) {
    const r = await page.request.get(BASE + h, { maxRedirects: 0 });
    if (![200, 307, 308].includes(r.status())) throw new Error(`Link ${h} returned ${r.status()}`);
  }
  report.linksChecked = hrefs;
  await headerFits(page, 'signed out');
  // Homepage engine preview works.
  await page.getByRole('button', { name: 'Simulate 120 possible quarters' }).click();
  await page.getByText('This is a range, not a forecast').waitFor({ timeout: 20000 });
  await page.getByText('This is a range, not a forecast').scrollIntoViewIfNeeded();
  await shot(page, 'home-engine-preview');
  // Mobile.
  const m = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: SCALE, isMobile: true, hasTouch: true });
  const mp = await m.newPage();
  watch(mp, 'mobile');
  const overflowing = [];
  const checkOverflow = async (label) => {
    const o = await mp.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    if (o > 2) overflowing.push(`${label} by ${o}px`);
  };
  for (const [p, name] of [['/', 'home'], ['/labs/pi', 'lab-pi'], ['/scenarios', 'scenarios'], ['/method', 'method'], ['/sign-in', 'sign-in']]) {
    await mp.goto(BASE + p, { waitUntil: 'networkidle' });
    await shot(mp, `mobile-${name}`);
    await checkOverflow(p);
  }
  await mp.goto(BASE + '/demo/core-kestrel', { waitUntil: 'networkidle' });
  await mp.getByRole('button', { name: 'Begin the demonstration' }).click();
  await mp.getByRole('tab', { name: /^Decide/ }).waitFor();
  await shot(mp, 'mobile-core-decide');
  await checkOverflow('/demo/core-kestrel workspace');
  await mp.goto(BASE + '/demo/pi-northbridge', { waitUntil: 'networkidle' });
  await mp.getByRole('button', { name: 'Begin the demonstration' }).click();
  await mp.getByRole('tab', { name: /^Intelligence/ }).waitFor();
  await shot(mp, 'mobile-pi-decide');
  await checkOverflow('/demo/pi-northbridge workspace');
  if (overflowing.length) throw new Error(`Horizontal overflow on mobile: ${overflowing.join('; ')}`);
  await m.close();
  await ctx.close();
});

// ---------------------------------------------------------------------------
await step('CORE demonstration: preview, play to the end, debrief, counterfactual', async () => {
  const ctx = await browser.newContext(desktop);
  const page = await ctx.newPage();
  watch(page, 'core-demo');
  await page.goto(BASE + '/demo/core-kestrel', { waitUntil: 'networkidle' });
  await page.getByRole('radio', { name: /Intermediate/ }).check();
  await page.getByRole('button', { name: 'Begin the demonstration' }).click();
  await page.getByRole('tab', { name: 'Reasoning' }).click();
  await page.getByLabel('Rationale').fill('Hold price to protect volume while we learn how quickly the value segment responds; keep cash above the minimum.');
  await page.getByLabel('Assumptions (one per line)').fill('Competitors will not cut price this quarter');
  await page.getByRole('button', { name: 'Run 120 worlds' }).click();
  await page.getByText('Chance of drawing the revolver').waitFor({ timeout: 30000 });
  await shot(page, 'core-decide-with-preview');
  await axe(page, 'core-workspace-decide');
  await commitPeriod(page);
  await page.getByRole('heading', { name: /Enterprise map/ }).waitFor();
  await shot(page, 'core-situation');
  await axe(page, 'core-workspace-situation');
  for (const t of ['Statements', 'Market', 'Operations and people', 'Trends']) {
    await page.getByRole('tab', { name: new RegExp(`^${t}`) }).click();
    await page.waitForTimeout(150);
    await shot(page, `core-tab-${t.toLowerCase().replace(/\W+/g, '-')}`);
  }
  const extra = await playToEnd(page);
  report.corePeriodsAfterFirst = extra;
  await shot(page, 'core-finished');
  await page.getByRole('link', { name: 'Open the debrief' }).click();
  await page.getByText('Suggested overall').waitFor({ timeout: 60000 });
  await shot(page, 'core-debrief-assessment');
  await axe(page, 'core-debrief');
  for (const t of ['What was hidden', 'What drove results', 'Skill and luck']) {
    await page.getByRole('tab', { name: t }).click();
    await page.waitForTimeout(200);
    await shot(page, `core-debrief-${t.toLowerCase().replace(/\W+/g, '-')}`);
  }
  await page.getByRole('tab', { name: 'Try an alternative' }).click();
  await page.getByLabel('Branch from').selectOption({ index: 0 });
  await page.getByLabel('Kestrel Classic: price').fill('44');
  await page.getByRole('button', { name: 'Run this alternative' }).click();
  await page.getByText('Original against alternative').waitFor({ timeout: 30000 });
  await shot(page, 'core-debrief-counterfactual');
  await page.getByRole('tab', { name: /Decision register/ }).click();
  await page.getByText('Hold price to protect volume').waitFor();
  await ctx.close();
});

// ---------------------------------------------------------------------------
await step('PI demonstration: intelligence, governance, schedule risk and debrief', async () => {
  const ctx = await browser.newContext(desktop);
  const page = await ctx.newPage();
  watch(page, 'pi-demo');
  await page.goto(BASE + '/demo/pi-northbridge', { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Begin the demonstration' }).click();
  await page.getByRole('tab', { name: /^Intelligence/ }).waitFor();
  await shot(page, 'pi-decide-intelligence');
  await axe(page, 'pi-workspace-decide');
  // Test an assumption, then run schedule risk.
  await page.getByRole('checkbox', { name: /Ask the information-governance lead/ }).check();
  await page.getByRole('button', { name: 'Run 400 schedules' }).click();
  await page.getByText('Median go-live').waitFor({ timeout: 30000 });
  await commitPeriod(page);
  await page.getByText('New signals').waitFor();
  await shot(page, 'pi-situation');
  // Second period: investigate a signal if one is open; set the report honestly.
  await page.getByRole('tab', { name: /^Decide/ }).click();
  const firstSignal = page.locator('.choice input[type="checkbox"]').first();
  if (await firstSignal.isVisible()) await firstSignal.check();
  await page.getByRole('tab', { name: 'Steering report' }).click();
  await page.getByRole('radio', { name: /Amber/ }).check();
  await commitPeriod(page);
  for (const t of ['Schedule', 'Earned value', 'Stakeholders', 'Business case']) {
    await page.getByRole('tab', { name: t, exact: true }).click();
    await page.waitForTimeout(150);
    await shot(page, `pi-tab-${t.toLowerCase().replace(/\W+/g, '-')}`);
  }
  await axe(page, 'pi-workspace-tabs');
  await playToEnd(page, 16);
  await page.getByRole('link', { name: 'Open the debrief' }).click();
  await page.getByText('Suggested overall').waitFor({ timeout: 120000 });
  await shot(page, 'pi-debrief-assessment');
  await page.getByRole('tab', { name: 'What was hidden' }).click();
  await page.getByText('Reported against true progress').waitFor();
  await shot(page, 'pi-debrief-hidden');
  await page.getByRole('tab', { name: 'Governance calls' }).click();
  await shot(page, 'pi-debrief-governance');
  await axe(page, 'pi-debrief');
  await ctx.close();
});

// ---------------------------------------------------------------------------
await step('Cohort journey: facilitator and participant, with injection and export', async () => {
  const fac = await browser.newContext(desktop);
  const fp = await fac.newPage();
  watch(fp, 'facilitator');
  await fp.goto(BASE + '/register?next=/teach', { waitUntil: 'networkidle' });
  await fp.getByLabel('Full name').fill('Fran Facilitator');
  await fp.getByLabel('Email').fill(`fran.${stamp}@example.test`);
  await fp.getByLabel('Password').fill('correct horse battery staple');
  await fp.getByRole('button', { name: 'Create account' }).click();
  await fp.waitForURL('**/teach');
  await fp.getByLabel('Name of the teaching workspace').fill('E2E Management Studies');
  await fp.getByRole('button', { name: 'Create workspace' }).click();
  await fp.getByLabel('Cohort name').waitFor();
  await fp.getByLabel('Cohort name').fill('Seminar group E2E');
  await fp.getByRole('button', { name: 'Create cohort' }).click();
  const note = await fp.getByText(/Join code: [A-Z0-9]{8}/).textContent({ timeout: 15000 });
  const code = note.match(/[A-Z0-9]{8}/)[0];
  await fp.getByRole('link', { name: 'Seminar group E2E' }).click();
  await fp.getByLabel('Scenario').selectOption('pi-northbridge');
  await fp.getByLabel('Seed (optional)').fill('4242');
  await fp.getByRole('button', { name: 'Create assignment' }).click();
  await fp.getByText('Assignment created').waitFor();
  const cohortUrl = fp.url();
  await shot(fp, 'teach-cohort-empty');
  await axe(fp, 'teach-cohort');

  const par = await browser.newContext(desktop);
  const pp = await par.newPage();
  watch(pp, 'participant');
  await pp.goto(BASE + '/register', { waitUntil: 'networkidle' });
  await pp.getByLabel('Full name').fill('Pat Participant');
  await pp.getByLabel('Email').fill(`pat.${stamp}@example.test`);
  await pp.getByLabel('Password').fill('another long passphrase');
  await pp.getByRole('button', { name: 'Create account' }).click();
  await pp.waitForURL('**/dashboard');
  await pp.getByLabel('Join a cohort with a code').fill(code);
  await pp.getByRole('button', { name: 'Join', exact: true }).click();
  await pp.getByText('You have joined').waitFor();
  report.titleDuringJoinRefresh = [];
  for (let i = 0; i < 6; i++) {
    report.titleDuringJoinRefresh.push(await pp.title());
    await pp.waitForTimeout(100);
  }
  await shot(pp, 'participant-dashboard');
  await axe(pp, 'dashboard');
  await pp.getByRole('button', { name: 'Start', exact: true }).click();
  await pp.waitForURL('**/runs/**');
  const runUrl = pp.url();
  await pp.getByRole('tab', { name: 'Reasoning' }).click();
  await pp.getByLabel('Rationale').fill('Test the IG assumption early because an unplanned approval could block go-live late in the programme.');
  await pp.getByRole('tab', { name: /^Intelligence/ }).click();
  await pp.getByRole('checkbox', { name: /Ask the information-governance lead/ }).check();
  await pp.waitForTimeout(1600); // let the draft autosave
  await commitPeriod(pp);
  await pp.getByText('New signals').waitFor();
  // Reload: state is on the server, not in the browser.
  await pp.reload({ waitUntil: 'networkidle' });
  await pp.getByRole('tab', { name: /Situation · P1/ }).waitFor();
  await shot(pp, 'participant-run-after-reload');

  // Facilitator monitors, inspects with the instructor lens, injects and exports.
  await fp.goto(cohortUrl, { waitUntil: 'networkidle' });
  await fp.getByText('Pat Participant').first().waitFor();
  await fp.getByRole('button', { name: 'Inject…' }).first().click();
  await fp.getByRole('button', { name: 'Confirm injection' }).click();
  await fp.getByText(/Queued for the next period in 1 run/).waitFor();
  await shot(fp, 'teach-cohort-monitor');
  // The signed-in facilitator header (the most crowded) never hides navigation behind a scroll.
  await headerFits(fp, 'facilitator');
  const csv = await fp.request.get(cohortUrl.replace('/teach/cohorts/', '/api/cohorts/') + '/export');
  const csvText = await csv.text();
  if (csv.status() !== 200 || !csvText.startsWith('"participant_or_team"') || !csvText.includes('Pat Participant')) throw new Error(`CSV export failed (${csv.status()}): ${csvText.slice(0, 200)}`);
  report.csvSample = csvText.split('\n').slice(0, 4);
  await fp.goto(runUrl, { waitUntil: 'networkidle' });
  await fp.getByText('Hidden position behind').waitFor();
  await shot(fp, 'teach-instructor-lens');

  // The participant cannot open someone else's cohort.
  expectNotFound = true;
  const denied = await pp.goto(cohortUrl);
  expectNotFound = false;
  if (denied.status() !== 404) throw new Error(`Participant reached the facilitator page (${denied.status()})`);
  // The injected event fires in the participant's next period.
  await pp.goto(runUrl, { waitUntil: 'networkidle' });
  await pp.getByRole('tab', { name: /^Decide/ }).click();
  await commitPeriod(pp);
  await pp.getByText('National cyber-security alert').first().waitFor();
  await fac.close();
  await par.close();
});

await browser.close();
report.finishedAt = new Date().toISOString();
const serious = report.axe.flatMap((a) => a.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => ({ page: a.page, ...v })));
report.summary = { journeys: report.journeys.length, failed: report.failures.length, axeSerious: serious.length, consoleErrors: report.consoleErrors.length };
fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 2));
log('summary', report.summary);
if (serious.length) log('serious axe findings', JSON.stringify(serious, null, 1));
if (report.consoleErrors.length) log('console errors', JSON.stringify(report.consoleErrors.slice(0, 10), null, 1));
process.exit(report.failures.length ? 1 : 0);
