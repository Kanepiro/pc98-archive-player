// Bake the public Player's reference glyphs for browsers whose Canvas font
// metrics clip a glyph (notably underscore on the Linux WebKit phone profile).
import {writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {serve,root} from '../tests/server.mjs';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const local=await serve(),browser=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined});
try{
  const page=await browser.newPage();await page.goto(local.url+'/lab');
  const atlas=await page.evaluate(async()=>{
    const {ensureTaslFont}=await import('/ref/tasl-font.js');await ensureTaslFont();
    const {makeGlyphAtlas}=await import('/ref/tsl-quality.js');
    const {drawTSL}=await import('/ref/tsl.js');
    const c=document.createElement('canvas');
    return makeGlyphAtlas(6).map(({char,columns,mask})=>{
      drawTSL(c,{width:columns,height:1,frames:[char]},0);
      const bytes=c.getContext('2d').getImageData(0,0,c.width,c.height).data;
      return {char,columns,mask:[...mask].map(n=>Math.round(n*255)),rgba:btoa(String.fromCharCode(...bytes))};
    });
  });
  await writeFile(resolve(root,'public/engine/quality-reference.json'),JSON.stringify(atlas));
}finally{await browser.close();local.close();}
