// Run against a local Praxis server, with Playwright and Chromium installed.
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
const require=createRequire(import.meta.url);
const {chromium}=require('playwright');
const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{})});
const base=process.env.BASE_URL??'http://localhost:3000';
const errors=[];
try{
 const page=await browser.newPage({viewport:{width:1440,height:1000},reducedMotion:'reduce',colorScheme:'light'});
 page.on('pageerror',e=>errors.push(String(e)));
 await page.goto(base+'/demo/pi-estuary',{waitUntil:'networkidle'});
 await page.getByRole('heading',{name:'Estuary Gateway Logistics',exact:true}).waitFor();
 await page.getByLabel('World seed').fill('41');
 await page.getByRole('button',{name:'Begin the demonstration'}).click();
 await page.getByRole('tab',{name:/^Intelligence/}).waitFor();
 await page.getByRole('checkbox',{name:/Independent grid load assessment/}).check();
 await page.getByRole('button',{name:'Run 400 schedules'}).click();
 await page.getByText('Median go-live').waitFor();
 for(let n=0;n<16;n++){
   if(await page.getByRole('link',{name:'Open the debrief'}).isVisible())break;
   await page.getByRole('button',{name:/^Commit decisions for/}).click();
   await page.getByRole('button',{name:/^Confirm and run/}).click();
   await page.getByRole('button',{name:/^Commit decisions for/}).or(page.getByRole('link',{name:'Open the debrief'})).first().waitFor();
 }
 await page.getByRole('link',{name:'Open the debrief'}).click();
 await page.getByText('Suggested overall').waitFor({timeout:120000});
 await page.getByRole('tab',{name:'What was hidden'}).click();
 await page.getByText('Reported against true progress').waitFor();
 assert.deepEqual(errors,[]);
 console.log('Estuary: scenario, assumption test, schedule Monte Carlo, full simulation, assessment and hidden-state debrief passed.');
}finally{await browser.close();}
