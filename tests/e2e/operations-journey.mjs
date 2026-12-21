// Run against a local Praxis server. No database or account is needed.
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const axe = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
const browser = await chromium.launch({ headless: true, ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}) });
const base = process.env.BASE_URL ?? 'http://localhost:3000';
const out = process.env.OPERATIONS_E2E_OUT;
if (out) fs.mkdirSync(out, { recursive: true });
const errors = [], checks = [];
try {
  for (const [scenario, weeks, title] of [['riverbend',12,'Riverbend Components'],['savana',10,'Savana Cold Chain'],['nordwind',14,'Nordwind Drives']]) {
    const page = await browser.newPage({ viewport:{width:1440,height:1000}, reducedMotion:'reduce', colorScheme:'light', acceptDownloads:true });
    page.on('pageerror', e => errors.push(String(e)));
    page.on('console', m => { if(m.type()==='error') errors.push(m.text()); });
    await page.goto(base+'/labs/operations?scenario='+scenario, {waitUntil:'networkidle'});
    await page.getByRole('heading',{name:title,exact:true}).waitFor();
    await page.getByRole('button',{name:'Commit week 1 decisions'}).waitFor();
    await page.getByRole('slider',{name:/Secondary supplier share/}).focus();
    await page.keyboard.press('End');
    for(let w=1;w<=weeks;w++) {
      await page.getByRole('button',{name:'Commit week '+w+' decisions'}).click();
      await page.getByRole('heading',{name:'Week '+w+' operational report'}).waitFor();
    }
    assert.equal(await page.getByRole('button',{name:'Run completed'}).isDisabled(), true);
    await page.getByRole('slider',{name:/Secondary supplier share/}).focus();
    await page.keyboard.press('Home');
    await page.getByRole('button',{name:'Replay alternative decision'}).click();
    await page.getByRole('heading',{name:'Alternative at week 1'}).waitFor();
    await page.getByRole('button',{name:'Compare policies in 64 worlds'}).click();
    await page.getByText('64 paired random worlds.',{exact:false}).waitFor();
    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('button',{name:'Export run JSON'}).click();
    const download = await downloadPromise;
    assert.match(download.suggestedFilename(), new RegExp(scenario));
    const data = JSON.parse(fs.readFileSync(await download.path(),'utf8'));
    assert.equal(data.state.history.length,weeks);
    assert.equal(data.state.scenarioId,scenario);
    await page.addScriptTag({content:axe});
    const violations = await page.evaluate(async () => (await window.axe.run({runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}})).violations.map(v=>({id:v.id,impact:v.impact,targets:v.nodes.map(n=>n.target),detail:v.nodes.map(n=>n.failureSummary)})));
    checks.push({scenario,weeks,violations});
    await page.evaluate(() => window.scrollTo(0,0));
    if(out && scenario==='riverbend') await page.screenshot({path:path.join(out,'operations-desktop.png'),fullPage:true});
    await page.setViewportSize({width:390,height:844});
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1),true,'Mobile page must not overflow horizontally');
    await page.evaluate(() => window.scrollTo(0,0));
    if(out && scenario==='riverbend') await page.screenshot({path:path.join(out,'operations-mobile.png'),fullPage:true});
    await page.close();
  }
  console.log(JSON.stringify({checks,errors},null,2));
  assert.deepEqual(errors,[]);
  assert.equal(checks.flatMap(c=>c.violations).length,0);
} finally { await browser.close(); }
