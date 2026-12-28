import {chromium} from '@playwright/test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {join} from 'node:path';
import {parseTSL} from '../public/tsl.js';

const {PLAYER_URL,CHROME_PATH,PAINT_CLIP,PAINT_RESULTS}=process.env;
assert.ok(PLAYER_URL && PAINT_CLIP && PAINT_RESULTS);
await mkdir(PAINT_RESULTS,{recursive:true});
const browser=await chromium.launch({executablePath:CHROME_PATH});
const modes=['legacy','halftone','quality','artisan'];
const supportsPaint=process.env.PAINT_PREVIOUS!=='1';
if(supportsPaint)modes.push('paint');
if(process.env.PAINT_SHIFT!=='0'&&supportsPaint)modes.push('shift');
const results=[];
try{
 const page=await browser.newPage({acceptDownloads:true});
 await page.goto(PLAYER_URL);await page.waitForFunction(()=>!!window.playerDiagnostics);
 await page.click('#tab-converter');
 const style=page.locator('#video-style'),size=page.locator('#video-mode4-size');
 assert.deepEqual(await style.locator('option').evaluateAll(options=>options.map(o=>o.value)),modes);
 await style.selectOption('artisan');await size.selectOption('30');
 if(supportsPaint){
  await style.selectOption('paint');await size.selectOption('20');await style.selectOption('artisan');
 }
 assert.equal(await size.inputValue(),'30');
 assert.deepEqual(await size.locator('option').evaluateAll(opts=>opts.map(o=>Number(o.value)).sort((a,b)=>a-b)),[30,40,60]);
 if(supportsPaint){await style.selectOption('paint');assert.equal(await size.inputValue(),'20');}
 await page.setInputFiles('#video-file',PAINT_CLIP);
 await page.selectOption('#video-mode','pc98');
 await page.selectOption('#video-fps','10');
 if(modes.includes('shift')){await style.selectOption('shift');assert.equal(await size.inputValue(),'20');}
 await page.click('#auto-tune');
 await page.waitForFunction(()=>/場面を解析 ·|適切な提案|自動解析できません/.test(document.querySelector('#auto-tune-status').textContent),null,{timeout:240000});
 const tone=await page.locator('#auto-tune-status').innerText();
 assert.ok(!tone.includes('できません'),tone);
 for(const [id,value] of [['video-brightness','0'],['video-contrast','1'],['video-gamma','1']]){
  await page.locator('#'+id).evaluate((e,v)=>{e.value=v;e.dispatchEvent(new Event('input',{bubbles:true}));},value);
 }
 for(const mode of modes){
  await style.selectOption(mode);
  if(mode==='paint')await size.selectOption('20');
  await page.check('#video-direct-mp4');
  await page.click('#convert-tsl');
  await page.waitForFunction(()=>!document.querySelector('#direct-mp4-download').hidden||/失敗|変換できません/.test(document.querySelector('#converter-status').textContent),null,{timeout:240000});
  assert.ok(await page.locator('#direct-mp4-download').isVisible(),await page.locator('#converter-status').innerText());
  const getDownload=async(selector,file)=>{
   const [d]=await Promise.all([page.waitForEvent('download'),page.click(selector)]);
   await d.saveAs(file);
  };
  const video=join(PAINT_RESULTS,mode+'.mp4'),tsl=join(PAINT_RESULTS,mode+'.TSL');
  await getDownload('#direct-mp4-download',video);await getDownload('#tsl-download',tsl);
  const bytes=await readFile(tsl),parsed=parseTSL(new TextDecoder('shift_jis',{fatal:true}).decode(bytes));
  const tracks=JSON.parse(execFileSync('ffprobe',['-v','error','-show_entries','stream=codec_name,width,height,nb_frames,start_time,duration','-of','json',video])).streams;
  assert.equal(tracks[0].codec_name,'h264');assert.equal(tracks[1].codec_name,'aac');
  execFileSync('ffmpeg',['-v','error','-xerror','-i',video,'-f','null','-']);
  if(mode==='paint'||mode==='shift'){
   assert.equal(+tracks[0].nb_frames,parsed.frames.length);
   assert.deepEqual([tracks[0].width,tracks[0].height],[parsed.shiftWidth,parsed.shiftHeight]);
   assert.ok(Math.abs(+tracks[0].duration-parsed.duration)<.001);
   await page.click('#preview-tsl');await page.click('#play');await page.waitForFunction(()=>window.playerDiagnostics.seconds>0);await page.click('#tab-converter');
  }
  results.push({mode,sha256:createHash('sha256').update(bytes).digest('hex'),frames:parsed.frames.length,tracks});
  await writeFile(join(PAINT_RESULTS,'results.json'),JSON.stringify({tone,results},null,2));
  console.log(mode,parsed.frames.length,tracks[0].duration);
 }
}finally{await browser.close();}
