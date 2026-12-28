import assert from 'node:assert/strict';
import {chromium} from '@playwright/test';
import {readFile,writeFile} from 'node:fs/promises';

const {PLAYER_URL,PAINT_CLIP,UI_RESULT,CHROME_PATH}=process.env;
const source=await readFile(PAINT_CLIP), browser=await chromium.launch({executablePath:CHROME_PATH});
const results=[];
try {
 for(const [width,height] of [[320,640],[360,740],[390,844],[430,932],[844,390],[1440,900]]){
  const page=await browser.newPage({viewport:{width,height},isMobile:width<900,hasTouch:width<900});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(PLAYER_URL);await page.click('#tab-converter');
  const advanced=page.locator('#advanced-settings'), toggle=advanced.locator('summary');
  assert.equal(await advanced.evaluate(e=>e.open),false);
  assert.equal(await page.locator('#video-direct-mp4').isChecked(),false);
  assert.equal(await page.locator('#convert-tsl').isDisabled(),true);
  const name='山の稜線と星空・'.repeat(15)+'撮影.mp4';
  await page.setInputFiles('#video-file',{name,mimeType:'video/mp4',buffer:source});
  await page.waitForFunction(()=>document.querySelector('#video-meta').textContent.includes('px'));
  assert.equal(await page.locator('#video-name').textContent(),name);
  assert.equal(await page.locator('#tsl-result').isVisible(),false);
  const sizes=page.locator('#video-mode4-size');
  for(const [mode,values,standard] of [['artisan',[30,40,60],60],['paint',[20,30,40,60],60],['shift',[20,30,40,60,80,100,120],20]]){
   await page.selectOption('#video-style',mode);
   assert.equal(await sizes.inputValue(),String(standard));
   const options=await sizes.locator('option').evaluateAll(rows=>rows.map(o=>[+o.value,o.text.includes('標準')]));
   assert.deepEqual(options,values.map(n=>[n,n===standard]));
   assert.ok(await page.locator('#video-font-px').isHidden());
   await sizes.selectOption(String(values[0]===standard?values.at(-1):values[0]));
  }
  for(const [mode,expected] of [['paint','20'],['artisan','30'],['shift','120']]){
   await page.selectOption('#video-style',mode);assert.equal(await sizes.inputValue(),expected);
  }
  await page.selectOption('#video-style','legacy');assert.equal(await page.locator('#video-font-px').inputValue(),'24');
  await toggle.click();await page.locator('#video-brightness').fill('15');await toggle.click();await toggle.click();
  assert.equal(await page.locator('#video-brightness').inputValue(),'15');
  await page.selectOption('#video-font-render','native16');assert.equal(await page.locator('#video-font-px').isHidden(),true);
  await page.selectOption('#video-font-render','legacy');assert.equal(await page.locator('#video-font-px').inputValue(),'24');
  await page.selectOption('#video-style','shift');assert.ok(await page.locator('#tone-edge').isHidden());
  await page.selectOption('#video-mode','pc98');assert.ok(await page.locator('#video-fit').isHidden()&&await page.locator('#crop-x').isHidden());
  const brightness=page.locator('#video-brightness');await brightness.focus();
  if(width<=430){
   await page.setViewportSize({width,height:Math.max(270,height-320)});
   await brightness.scrollIntoViewIfNeeded();await brightness.fill('-10');
   assert.equal(await page.locator('.action-bar').evaluate(e=>getComputedStyle(e).position),'static');
   await page.setViewportSize({width,height});
  }
  await toggle.click();await page.evaluate(()=>scrollTo(0,0));
  const geometry=await page.evaluate(()=>{
   const rect=id=>document.getElementById(id).getBoundingClientRect();
   return {width:innerWidth,height:innerHeight,scrollWidth:document.documentElement.scrollWidth,ctaTop:rect('convert-tsl').top,ctaBottom:rect('convert-tsl').bottom,
    tapTargets:Object.fromEntries(['video-choose','video-style','video-mode','video-mode4-size','video-fps','auto-tune','convert-tsl'].map(id=>[id,rect(id).height]))};
  });
  assert.equal(geometry.scrollWidth,width);
  assert.ok(Object.values(geometry.tapTargets).every(h=>h>=44));
  if(width<=430)assert.ok(geometry.ctaBottom<=height&&geometry.ctaTop>=0,JSON.stringify(geometry));
  assert.deepEqual(errors,[]);results.push(geometry);await page.close();
 }
 if(UI_RESULT)await writeFile(UI_RESULT,JSON.stringify(results,null,2));
 console.log('PASS',results.map(r=>r.width+'x'+r.height).join(', '));
}finally{await browser.close();}
