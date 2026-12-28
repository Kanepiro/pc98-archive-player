import {chromium} from '@playwright/test';
import {createHash} from 'node:crypto';
import {readFile,writeFile} from 'node:fs/promises';
import assert from 'node:assert/strict';

const {PLAYER_URL,CHROME_PATH,PAINT_CLIP,PAINT_ORACLE,PAINT_RESUME_RESULT}=process.env;
const expected=JSON.parse(await readFile(PAINT_ORACLE,'utf8')).runs.find(r=>r.cell===20).hash;
const browser=await chromium.launch({executablePath:CHROME_PATH});
try{
 const page=await browser.newPage({acceptDownloads:true});
 await page.goto(PLAYER_URL);await page.click('#tab-converter');
 await page.selectOption('#video-style','paint');await page.selectOption('#video-mode4-size','20');
 await page.selectOption('#video-mode','pc98');await page.selectOption('#video-fps','10');
 await page.setInputFiles('#video-file',PAINT_CLIP);
 await page.evaluate(()=>{
  const node=document.querySelector('#converter-detail');
  const observer=new MutationObserver(()=>{
   if(!node.textContent.includes('途中保存済み 16画面'))return;
   observer.disconnect();document.querySelector('#cancel-tsl').click();
  });
  observer.observe(node,{childList:true,subtree:true,characterData:true});
 });
 await page.click('#convert-tsl');
 await page.waitForFunction(()=>document.querySelector('#converter-status').textContent==='変換を中止しました',null,{timeout:180000});
 const before=await page.evaluate(async()=>{const {readCheckpointSummary}=await import('/tsl-checkpoint.js');
  const j=await readCheckpointSummary();return {engine:j.engineVersion,done:j.done,total:j.total};});
 assert.equal(before.done,16);assert.equal(before.engine,55020);
 await page.reload();await page.click('#tab-converter');await page.setInputFiles('#video-file',PAINT_CLIP);
 await page.waitForFunction(()=>document.querySelector('#converter-status').textContent.includes('16 / 31画面から再開'));
 assert.equal(await page.locator('#video-style').inputValue(),'paint');assert.equal(await page.locator('#video-mode4-size').inputValue(),'20');
 await page.click('#convert-tsl');await page.waitForFunction(()=>document.querySelector('#converter-status').textContent==='変換が完了しました',null,{timeout:180000});
 const [d]=await Promise.all([page.waitForEvent('download'),page.click('#tsl-download')]);
 const hash=createHash('sha256');for await(const buf of await d.createReadStream())hash.update(buf);
 const sha256=hash.digest('hex');assert.equal(sha256,expected);
 await writeFile(PAINT_RESUME_RESULT,JSON.stringify({before,restoredSize:20,sha256},null,2));
}finally{await browser.close();}
