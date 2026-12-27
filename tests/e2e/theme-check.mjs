/**
 * Both themes (command dark, briefing light) on the public pages and the
 * demonstrations: axe-core WCAG 2.2 A/AA, no horizontal overflow at 390, 768,
 * 1024, 1440 and 1920 px, and screenshots for review.
 * Usage: BASE_URL=http://localhost:3100 node tests/e2e/theme-check.mjs
 */
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const AXE = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
const BASE = process.env.BASE_URL ?? 'http://localhost:3100';
const OUT = 'docs/evidence/themes/';
fs.mkdirSync(OUT, { recursive: true });
const PAGES = ['/', '/labs/core', '/labs/pi', '/labs/operations', '/scenarios', '/scenarios/core-kestrel', '/scenarios/capstone-kestrel', '/teaching', '/method', '/status', '/privacy', '/sign-in', '/register', '/demo/core-kestrel', '/demo/pi-northbridge'];
const WIDTHS = [390, 768, 1024, 1440, 1920];
const failures = [];
const summary = [];
const browser = await chromium.launch();
for (const theme of ['dark', 'light']) {
  for (const width of WIDTHS) {
    const ctx = await browser.newContext({ viewport: { width, height: 900 } });
    if (theme === 'light') await ctx.addInitScript(() => localStorage.setItem('praxis-theme', 'light'));
    const page = await ctx.newPage();
    for (const path of PAGES) {
      await page.goto(BASE + path, { waitUntil: 'networkidle' });
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      if (overflow > 1) failures.push(`${theme} ${width}px ${path}: horizontal overflow ${overflow}px`);
      if (width === 1440 || width === 390) {
        await page.addScriptTag({ content: AXE });
        const v = await page.evaluate(async () => {
          // @ts-ignore
          const r = await axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] } });
          return r.violations.map((x) => ({ id: x.id, impact: x.impact, nodes: x.nodes.length, sample: x.nodes[0]?.target }));
        });
        summary.push({ theme, width, path, violations: v });
        if (v.length) failures.push(`${theme} ${width}px ${path}: axe ${JSON.stringify(v)}`);
        if (width === 1440) await page.screenshot({ path: `${OUT}${theme}${path.replaceAll('/', '_') || '_home'}.jpg`, quality: 55 });
      }
    }
    await ctx.close();
  }
}
await browser.close();
fs.writeFileSync(OUT + 'report.json', JSON.stringify({ base: BASE, at: new Date().toISOString(), failures, summary }, null, 2));
console.log(`[themes] ${PAGES.length} pages × 2 themes × ${WIDTHS.length} widths; axe at 390 and 1440; failures: ${failures.length}`);
for (const f of failures) console.log('[themes] ✕ ' + f);
process.exit(failures.length ? 1 : 0);
