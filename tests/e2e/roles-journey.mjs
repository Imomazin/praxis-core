/**
 * Executive roles journey against a running PRAXIS server.
 *
 *   BASE_URL=http://localhost:3100 node tests/e2e/roles-journey.mjs
 *
 * A facilitator creates a capstone team assignment and makes one participant
 * chief executive and another finance director. The finance director sees the
 * Boardroom and other directors' areas as read only, sets a dividend and has
 * no commit button. The chief executive sees the dividend arrive without a
 * reload, chooses the posture and commits; the finance director's page then
 * shows the quarter's results. Checks: axe on the locked views, no console
 * errors. Writes screenshots and a JSON report to docs/evidence/roles/.
 */
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const AXE = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
const BASE = process.env.BASE_URL ?? 'http://localhost:3100';
const OUT = path.resolve(process.env.E2E_OUT ?? 'docs/evidence/roles');
fs.mkdirSync(OUT, { recursive: true });
const report = { base: BASE, startedAt: new Date().toISOString(), steps: [], axe: [], consoleErrors: [], failures: [] };
const stamp = Date.now().toString(36);
const log = (...a) => console.log('[roles]', ...a);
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
let fp, ceo, fin, code, runUrl;

await step('facilitator creates a team assignment and assigns executive roles', async () => {
  fp = await register(browser, 'Rowan Facilitator', `rowan.${stamp}@example.test`, '/teach');
  current = fp;
  await fp.getByLabel('Name of the teaching workspace').fill('E2E Executive School');
  await fp.getByRole('button', { name: 'Create workspace' }).click();
  await fp.getByLabel('Cohort name').waitFor();
  await fp.getByLabel('Cohort name').fill('Board simulation E2E');
  await fp.getByRole('button', { name: 'Create cohort' }).click();
  const note = await fp.getByText(/Join code: [A-Z0-9]{8}/).textContent({ timeout: 15000 });
  code = note.match(/[A-Z0-9]{8}/)[0];
  await fp.getByRole('link', { name: 'Board simulation E2E' }).click();
  await fp.waitForURL('**/teach/cohorts/**');
  await fp.getByLabel(/Team names/).fill('Helios');
  await fp.getByRole('button', { name: 'Add teams' }).click();
  await fp.getByText(/Teams \(Helios\)/).waitFor();
  await fp.getByLabel('Scenario').selectOption('capstone-kestrel');
  await fp.getByLabel('Mode').selectOption('team');
  await fp.getByRole('button', { name: 'Create assignment' }).click();
  await fp.getByText('Assignment created').waitFor();

  ceo = await register(browser, 'Cam Chief', `cam.${stamp}@example.test`);
  fin = await register(browser, 'Fen Finance', `fen.${stamp}@example.test`);
  for (const p of [ceo, fin]) {
    current = p;
    await p.getByLabel('Join a cohort with a code').fill(code);
    await p.getByRole('button', { name: 'Join', exact: true }).click();
    await p.getByText('You have joined').waitFor();
  }
  current = fp;
  await fp.reload({ waitUntil: 'networkidle' });
  for (const [who, role] of [['Cam Chief', 'Chief executive'], ['Fen Finance', 'Finance director']]) {
    const saved = () => fp.waitForResponse((r) => r.url().includes('/teams/members') && r.request().method() === 'PUT');
    let w = saved();
    await fp.getByLabel(`Team for ${who}`).selectOption({ label: 'Helios' });
    if (!(await w).ok()) throw new Error(`Team assignment failed for ${who}`);
    await fp.getByLabel(`Executive role for ${who}`).waitFor();
    w = saved();
    await fp.getByLabel(`Executive role for ${who}`).selectOption({ label: role });
    if (!(await w).ok()) throw new Error(`Role assignment failed for ${who}`);
  }
  await fp.reload({ waitUntil: 'networkidle' });
  for (const [who, role] of [['Cam Chief', 'chief-executive'], ['Fen Finance', 'finance']]) {
    const v = await fp.getByLabel(`Executive role for ${who}`).inputValue();
    if (v !== role) throw new Error(`${who} role is ${v}`);
  }
  await shot(fp, '01-facilitator-roles', true);
  await axe(fp, 'teach-roles');
});

await step('finance director: boardroom and other areas are read only; no commit button', async () => {
  current = fin;
  await fin.reload({ waitUntil: 'networkidle' });
  await fin.getByRole('button', { name: 'Start', exact: true }).click();
  await fin.waitForURL('**/runs/**');
  runUrl = fin.url();
  await fin.getByText('Your role: Finance director').waitFor();
  await fin.getByRole('tab', { name: /Boardroom/ }).click();
  await fin.getByText(/Read only: Cam Chief \(chief executive\) decides this area/).waitFor();
  if (!(await fin.getByRole('radio', { name: /Cost leadership/ }).isDisabled())) throw new Error('Posture is editable for the finance director');
  if (await fin.getByRole('button', { name: /^Review and commit/ }).count()) throw new Error('Finance director has a commit button');
  await fin.getByText(/Cam Chief commits the quarter/).waitFor();
  await shot(fin, '02-finance-boardroom-locked');
  await axe(fin, 'finance-boardroom');
  await fin.getByRole('tab', { name: /^Functions/ }).click();
  await fin.getByRole('tab', { name: 'Commercial' }).click();
  await fin.getByText(/Read only: Cam Chief \(chief executive\) decides this area/).waitFor();
  await shot(fin, '03-finance-commercial-locked');
  await axe(fin, 'finance-commercial');
  await fin.getByRole('tab', { name: 'Finance', exact: true }).click();
  const div = fin.getByLabel('Dividend');
  if (await div.isDisabled()) throw new Error('Dividend is locked for the finance director');
  await div.fill('20000');
  await div.blur();
  await fin.getByText('✓ Draft saved').waitFor({ timeout: 15000 });
  await shot(fin, '04-finance-own-area');
});

await step('chief executive sees the dividend arrive, chooses the posture and commits', async () => {
  current = ceo;
  await ceo.goto(runUrl, { waitUntil: 'networkidle' });
  await ceo.getByText('Your role: Chief executive').waitFor();
  await ceo.getByRole('tab', { name: /^Functions/ }).click();
  await ceo.getByRole('tab', { name: 'Finance', exact: true }).click();
  await ceo.getByText(/Read only: Fen Finance \(finance director\) decides this area/).waitFor();
  await ceo.waitForFunction(() => {
    const el = [...document.querySelectorAll('input')].find((i) => i.labels?.[0]?.textContent?.includes('Dividend'));
    return el && Number(el.value.replace(/[^0-9.]/g, '')) === 20000;
  }, null, { timeout: 15000 });
  await ceo.getByRole('tab', { name: /Boardroom/ }).click();
  await ceo.getByRole('radio', { name: /Cost leadership/ }).check();
  await ceo.waitForTimeout(1600);
  await ceo.getByRole('button', { name: /^Review and commit/ }).click();
  await ceo.getByRole('button', { name: 'Commit quarter' }).click();
  await ceo.locator('#reveal-h').waitFor({ timeout: 30000 });
  await shot(ceo, '05-ceo-committed');
});

await step("finance director's page shows the results without a reload", async () => {
  current = fin;
  await fin.locator('#reveal-h').waitFor({ timeout: 20000 });
  await fin.getByRole('tab', { name: /^Finance office/ }).click();
  await shot(fin, '06-finance-after-commit');
  await axe(fin, 'finance-after-commit');
});

await browser.close();
report.finishedAt = new Date().toISOString();
fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 2));
log(`steps ${report.steps.filter((s) => s.ok).length}/${report.steps.length}, console errors ${report.consoleErrors.length}`);
if (report.consoleErrors.length) log('console', report.consoleErrors);
process.exit(report.failures.length || report.consoleErrors.length ? 1 : 0);
