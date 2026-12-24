/**
 * Capstone journey against a running PRAXIS server.
 *
 *   BASE_URL=http://localhost:3100 node tests/e2e/capstone-journey.mjs
 *
 * Registers a participant, starts the Kestrel capstone, commits a posture,
 * proposes initiatives, commissions an audit, plays every quarter to the end
 * and opens the debrief. Checks: no hidden truths or seed in page payloads
 * during play, axe-core WCAG 2.x A/AA on every room, no console errors, no
 * horizontal overflow at 390px. Writes screenshots and a JSON report to
 * docs/evidence/capstone/.
 */
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const AXE = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
const BASE = process.env.BASE_URL ?? 'http://localhost:3100';
const OUT = path.resolve(process.env.E2E_OUT ?? 'docs/evidence/capstone');
fs.mkdirSync(OUT, { recursive: true });
const report = { base: BASE, startedAt: new Date().toISOString(), steps: [], axe: [], consoleErrors: [], failures: [], leaks: [] };
const stamp = Date.now().toString(36);
const log = (...a) => console.log('[capstone]', ...a);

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
    log('visible text:', (await page.locator('.cmd-body').innerText().catch(() => '')).slice(0, 600).replace(/\n+/g, ' | '));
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
page.on('pageerror', (e) => report.consoleErrors.push({ url: page.url(), text: String(e).slice(0, 300) }));

await step('homepage (command identity)', async () => {
  await page.goto(BASE + '/', { waitUntil: 'networkidle' });
  await page.getByRole('heading', { name: /Take command of/ }).waitFor();
  await shot(page, '01-home');
  await axe(page, 'home');
});

await step('capstone scenario page requires an account (no browser demo)', async () => {
  await page.goto(BASE + '/scenarios/capstone-kestrel', { waitUntil: 'networkidle' });
  await page.getByRole('link', { name: 'Sign in to run it' }).waitFor();
  if (await page.getByRole('link', { name: /demonstration/i }).count()) throw new Error('A demonstration link is offered for the capstone');
  expect404 = true;
  const r = await page.goto(BASE + '/demo/capstone-kestrel');
  await page.waitForLoadState('networkidle');
  expect404 = false;
  if (r?.status() !== 404) throw new Error(`/demo/capstone-kestrel returned ${r?.status()}`);
  await shot(page, '02-scenario');
});

await step('register and start the campaign', async () => {
  await page.goto(BASE + '/register?next=/scenarios/capstone-kestrel', { waitUntil: 'networkidle' });
  await page.getByLabel('Full name').fill('Casey Capstone');
  await page.getByLabel('Email').fill(`casey.${stamp}@example.test`);
  await page.getByLabel('Password').fill('a long capstone passphrase');
  await page.getByRole('button', { name: 'Create account' }).click();
  await page.waitForURL(/scenarios\/capstone-kestrel/);
  await page.getByRole('button', { name: 'Start a saved practice run' }).click();
  await page.waitForURL(/\/runs\//);
  await page.getByRole('heading', { name: 'Executive command centre' }).waitFor();
  report.runUrl = page.url();
  await checkLeaks(page, 'start');
});

await step('boardroom: commit posture and propose initiatives', async () => {
  await page.getByRole('tab', { name: /Boardroom/ }).click();
  await page.getByRole('radio', { name: /Cost leadership/ }).check();
  for (const name of ['Integrated planning system', 'Production academy']) {
    await page.locator('.cmd-card', { has: page.getByRole('heading', { name }) }).getByRole('checkbox').check();
  }
  await shot(page, '03-boardroom', true);
  await axe(page, 'boardroom');
});

await step('every room renders and passes axe', async () => {
  for (const [tab, file] of [['Situation', '04-situation'], ['Functions', '05-functions'], ['Intelligence', '06-intelligence'], ['Campaign', '07-campaign'], ['Finance office', '08-finance']]) {
    await page.getByRole('tab', { name: new RegExp(`^${tab}`) }).click();
    await shot(page, file, tab !== 'Situation');
    await axe(page, tab.toLowerCase());
  }
});

async function commit() {
  await page.getByRole('button', { name: /^Review and commit/ }).click();
  const before = (await page.locator('#reveal-h').count()) ? await page.locator('#reveal-h').textContent() : null;
  await page.getByRole('button', { name: 'Commit quarter' }).click();
  await page.getByRole('button', { name: 'Commit quarter' }).waitFor({ state: 'detached', timeout: 30000 });
  await page.waitForFunction((b) => { const h = document.querySelector('#reveal-h'); return h && h.textContent !== b; }, before, { timeout: 30000 });
}

await step('quarter 1 outcome reveal', async () => {
  await commit();
  await shot(page, '09-reveal-q1');
  await axe(page, 'reveal');
  await checkLeaks(page, 'after-q1');
});

await step('commission an audit and see the finding next quarter', async () => {
  await page.getByRole('tab', { name: /^Intelligence/ }).click();
  const audit = page.getByRole('checkbox', { name: /Commission an independent audit/ }).first();
  await audit.check();
  await commit();
  await page.getByRole('tab', { name: /^Intelligence/ }).click();
  await page.getByText(/Independent audit:/).first().waitFor();
  await shot(page, '10-finding', true);
  await checkLeaks(page, 'after-q2');
});

await step('finance room: returns, covenants, variance and a business case from the ledger', async () => {
  await page.getByRole('tab', { name: /^Finance office/ }).click();
  await page.getByRole('heading', { name: 'Value creation' }).waitFor();
  await page.getByRole('heading', { name: /^Variance: Q\d \d{4} against Q\d \d{4}/ }).waitFor();
  await page.getByRole('heading', { name: 'Covenants and liquidity' }).waitFor();
  // The business case responds to the learner's own forecast.
  const npvBefore = await page.locator('.fin-results dd').first().textContent();
  for (const q of [3, 4, 5, 6, 7, 8]) await page.getByRole('spinbutton', { name: `Q${q}`, exact: true }).fill('60000');
  await page.waitForFunction((b) => document.querySelector('.fin-results dd')?.textContent !== b, npvBefore);
  const irrText = await page.locator('.fin-results dd').nth(1).textContent();
  if (!/%$/.test(irrText.trim())) throw new Error(`IRR not computed: ${irrText}`);
  await shot(page, '08b-finance-q2', true);
  await axe(page, 'finance');
  await checkLeaks(page, 'finance');
});

await step('preview the next quarter on the information set', async () => {
  const res = page.waitForResponse((r) => r.url().includes('/preview') && r.request().method() === 'POST');
  await page.getByRole('button', { name: /^Preview Q/ }).click();
  const body = await (await res).text();
  for (const h of [...HIDDEN, 'finding', '"seed"']) if (body.includes(h)) report.leaks.push({ label: 'preview response', marker: h });
  await page.getByRole('heading', { name: /^Preview: Q\d \d{4} across 60 worlds/ }).waitFor();
  await shot(page, '10b-preview', true);
  await axe(page, 'preview');
  await checkLeaks(page, 'preview');
  await page.getByRole('button', { name: 'Close preview' }).click();
});

await step('play to the end of the campaign', async () => {
  for (let i = 0; i < 10; i++) {
    if (await page.getByRole('link', { name: 'Open the debrief' }).isVisible()) break;
    await commit();
  }
  await page.getByRole('link', { name: 'Open the debrief' }).waitFor();
  await page.getByRole('tab', { name: /^Situation/ }).click();
  await shot(page, '11-final-situation');
});

await step('debrief reveals programmes, intelligence and the board', async () => {
  await page.getByRole('link', { name: 'Open the debrief' }).click();
  await page.getByRole('heading', { name: 'What was really happening' }).waitFor();
  await page.getByRole('heading', { name: /Programme reveal/ }).waitFor();
  await shot(page, '12-debrief', true);
  await axe(page, 'debrief');
});

await step('debrief branch: change quarter 1 board decisions and replay', async () => {
  await page.getByRole('heading', { name: /Change one quarter/ }).waitFor();
  await page.getByLabel('Quarter to change').selectOption({ index: 0 });
  const boxes = page.getByRole('group', { name: 'Initiatives proposed to the board' }).getByRole('checkbox', { checked: true });
  if ((await boxes.count()) === 0) throw new Error('No initiatives were proposed in quarter 1');
  await boxes.first().uncheck();
  await page.getByRole('button', { name: 'Replay with this change' }).click();
  await page.getByRole('table', { name: /Your campaign against the branch/ }).waitFor();
  await shot(page, '12b-branch', true);
  await axe(page, 'debrief-branch');
});

await step('mobile layout (390px) has no horizontal overflow', async () => {
  const m = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, reducedMotion: 'reduce', storageState: await ctx.storageState() });
  const mp = await m.newPage();
  for (const [url, name] of [[BASE + '/', 'home'], [report.runUrl, 'command'], [report.runUrl + '/debrief', 'debrief']]) {
    await mp.goto(url, { waitUntil: 'networkidle' });
    const over = await mp.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    if (over > 1) throw new Error(`${name} overflows by ${over}px`);
    await shot(mp, `13-mobile-${name}`);
  }
  await m.close();
});

await browser.close();
if (report.leaks.length) report.failures.push('hidden information in page payload');
if (report.consoleErrors.length) report.failures.push('console errors');
report.finishedAt = new Date().toISOString();
fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 2));
log(`${report.steps.filter((s) => s.ok).length}/${report.steps.length} steps passed; leaks ${report.leaks.length}; console errors ${report.consoleErrors.length}`);
if (report.failures.length) {
  log('FAILURES:', report.failures.join('; '));
  process.exit(1);
}
