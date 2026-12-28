import {MAX_FRAMES,FRAME_LIMIT,checkTslBytes} from './tsl-limits.js';
import {parseShiftHeader,parseShiftPositions,validateShiftFrame,drawShiftGrid} from './tsl-shift-grid.js';
import {drawHalftone} from './tsl-halftone-raster.js';
import {halftoneColumns} from './tsl-halftone.js';
import {validateOutputSize} from './tsl-output-presets.js';
import {parsePositions} from './tsl-mode4.js';
import {drawSmallGrid} from './tsl-mode4-small.js';
import {drawMode4Grid as draw60,validateGridFrame as validate60} from './tsl-mode4-grid60.js';
import {drawMode4Grid,validateGridFrame} from './tsl-mode4-grid.js';
import {taslCanvasFont,assertTaslGlyphs} from './tasl-font.js';
// TASL_ and PC98_ are reserved in header comments. Ordinary comments and
// literal scene text can contain anything. Reject unknown or conflicting tags.
function validateDirectives(header){
 const seen=new Set();
 let cell=false,shift=false,offsets=false;
 for(const line of header.split('\n')){
  if(!/^\s*#\s*(?:TASL_|PC98_)/i.test(line))continue;
  const key=line.slice(2).split(' ',1)[0];
  if(key==='TASL_MODE4_OFFSETS'){
   if(!/^# TASL_MODE4_OFFSETS \d+ [A-Za-z0-9+/]+=*$/u.test(line))throw Error('文字位置ヘッダーが不正です');
   offsets=true;continue;
  }
  const isCell=/^# TASL_MODE4_CELL(?:20|30|40|60|120)$/.test(line);
  if(!(isCell||line==='# PC98_FONT_16X16'||line==='# TASL_HALFTONE_PROFILE 2001'||
       /^# TASL_OUTPUT_SIZE \d+ \d+$/.test(line)||
       /^# TASL_MODE4_TIMING \d+(?:\.\d+)? \d+(?:\.\d+)?$/.test(line)||
       /^# TASL_SHIFT_GRID 2 \d+ \d+ \d+$/.test(line)))
   throw Error('未対応または不正なTSL描画指定です：'+line.trim().slice(0,80));
  if(seen.has(key)||(isCell&&cell))throw Error('TSLの描画指定が重複しています');
  seen.add(key);cell||=isCell;shift||=key==='TASL_SHIFT_GRID';
 }
 const grid=cell||shift;
 if((cell&&shift)||(grid&&(seen.has('PC98_FONT_16X16')||seen.has('TASL_HALFTONE_PROFILE')))||
    (!grid&&seen.has('TASL_MODE4_TIMING'))||(offsets&&(!grid||seen.has('TASL_MODE4_CELL120'))))
  throw Error('TSL描画指定の組み合わせが不正です');
}
// Adapted from the user's TSL_Viewer.html. Timing uses an absolute clock.
export function parseTSL(text){
 return parseSections(text.replace(/\r\n?/g,'\n').replace(/\x1a+$/,'').split(/^\x0c[^\n]*\n/gm));
}
// CP932 trail bytes cannot contain CR, LF or FF. Decode each page separately
// to avoid several simultaneous full-size decoded copies on mobile devices.
export function parseTSLBytes(input,report){
 const bytes=input instanceof Uint8Array?input:new Uint8Array(input);
 checkTslBytes(bytes.byteLength);
 const decoder=new TextDecoder('shift_jis'),chunks=[];
 const decode=(start,end)=>decoder.decode(bytes.subarray(start,end)).replace(/\r\n?/g,'\n');
 let start=0;
 for(let i=bytes.indexOf(12);i>=0;i=bytes.indexOf(12,i+1)){
  if(i&&bytes[i-1]!==10&&bytes[i-1]!==13)continue;
  let end=i+1;
  while(end<bytes.length&&bytes[end]!==10&&bytes[end]!==13)end++;
  if(end===bytes.length)break;
  chunks.push(decode(start,i));
  if(chunks.length>MAX_FRAMES+2)throw Error(FRAME_LIMIT);
  if(bytes[end]===13&&bytes[end+1]===10)end++;
  start=end+1;i=end;
  report?.('ページ解析',25+25*start/bytes.length);
 }
 chunks.push(decode(start,bytes.length).replace(/\x1a+$/,''));
 return parseSections(chunks,report);
}
function parseSections(chunks,report){
 if(chunks.length<4)throw Error('TSLの改ページ区切りがありません');
 validateDirectives(chunks[0]);
 const halftoneTag=chunks[0].match(/^# TASL_HALFTONE_PROFILE (\d+)$/m);
 if(halftoneTag&&halftoneTag[1]!=='2001')throw Error('未対応のモード2字形です');
 const halftoneProfile=halftoneTag?2001:0;
 const native16=chunks[0].split('\n').some(line=>line.trim()==='# PC98_FONT_16X16');
 const timing=chunks[0].match(/^# TASL_MODE4_TIMING ([0-9.]+) ([0-9.]+)$/m);
 const sizeTags=[...chunks[0].matchAll(/^# TASL_MODE4_CELL(20|30|40|60|120)\s*$/gm)].map(m=>Number(m[1]));
 if(sizeTags.length>1)throw Error('モード4のセルサイズ指定が重複しています');
 const shift=parseShiftHeader(chunks[0]);
 const mode4CellSize=shift.mode4CellSize??(sizeTags[0]===120?0:(sizeTags[0]??0));
 const mode4Cell60=chunks[0].split('\n').some(line=>line.trim()==='# TASL_MODE4_CELL60');
 const mode4Cell120=chunks[0].split('\n').some(line=>line.trim()==='# TASL_MODE4_CELL120');
 const outputTag=chunks[0].match(/^# TASL_OUTPUT_SIZE (\d+) (\d+)$/m);
 const outputSize=outputTag?validateOutputSize(Number(outputTag[1]),Number(outputTag[2])):{};
 const hdr=[],names=[];
 for(const line of chunks[0].split('\n')){
  const val=line.trim();if(!val||val.startsWith('#'))continue;
  if(hdr.length<6)hdr.push(val.split('#')[0].trim().split(/\s+/)[0]);else names.push(val);
 }
 const count=Number(hdr[1]),width=Number(hdr[2]),height=Number(hdr[3]);
 if(count>MAX_FRAMES||chunks.length>MAX_FRAMES+3)throw Error(FRAME_LIMIT);
 if(!Number.isInteger(count)||count<1||!Number.isInteger(width)||width<1||width>(mode4CellSize?512:native16?480:200)||!Number.isInteger(height)||height<1||height>(mode4CellSize?256:native16?240:100))throw Error('TSLの画面数またはサイズが不正です');
 if(chunks.length<count+3)throw Error('TSLの画面データが不足しています');
 const frames=[];
 if(halftoneProfile&&(mode4CellSize||mode4Cell120))throw Error('描画方式が重複しています');
 if(shift.shiftProfile&&(width!==shift.width||height!==shift.height||!timing))throw Error('モード6グリッドまたは時刻指定が不正です');
 for(let i=0;i<count;i++){
  let frame=chunks[i+2].replace(/\n+$/,'');
  chunks[i+2]=null;
  if(Number(hdr[0])<1.04)frame=frame.split('\n').filter(line=>line!==''&&!line.startsWith('#')).join('\n');
  if(halftoneProfile){
   const rows=frame.split('\n');
   if(rows.length!==height||rows.some(r=>halftoneColumns(r)!==width))throw Error('モード2画面が不正です');
  }
  if(mode4CellSize)(shift.shiftProfile?validateShiftFrame:validate60)(frame.split('\n'),width,height);
  if(mode4Cell120)validateGridFrame(frame.split('\n'),width,height);
  frames.push(frame);
  report?.('画面の検証',50+(mode4CellSize?10:24)*(i+1)/count);
 }
 const onPosition=report?done=>report('文字位置の検証',60+14*done/count):undefined;
 const mode4Offsets=mode4CellSize?(shift.shiftProfile?parseShiftPositions:parsePositions)(chunks[0],frames,width,height,mode4CellSize,onPosition):null;
 const schedule=[],waits=[];let duration=0,scriptLoop=false;
 for(const line of chunks[1].split('\n')){
  const match=line.split('#')[0].trim().match(/^(\d+)\s+(\d+)$/);if(!match)continue;
  const frame=Number(match[1]),ticks=Number(match[2]);if(frame===0){
   if(ticks===1){scriptLoop=true;break;}
   if(ticks!==0)throw Error('未対応のTSLスケジュール命令です');
   waits.push({time:duration,frame:schedule.at(-1)?.frame??0});continue;
  }
  if(frame<1||frame>count||ticks>360000)throw Error('TSLの再生順序または待機時間が不正です');
  schedule.push({frame:frame-1,start:duration});duration+=Math.max(1,ticks)/60;
 }
 if(!schedule.length)for(let i=0;i<count;i++){schedule.push({frame:i,start:duration});duration+=.1;}
 let mode4Fps=null;
 if((mode4CellSize||mode4Cell120)&&timing){
  mode4Fps=Number(timing[1]);const seconds=Number(timing[2]);
  if(!Number.isFinite(mode4Fps)||mode4Fps<1||mode4Fps>30||!Number.isFinite(seconds)||seconds<=0||seconds>7200||Math.ceil(seconds*mode4Fps)!==count)throw Error('モード4の時刻情報が不正です');
  // The modern clock replaces the whole 60 Hz compatibility schedule.
  waits.length=0;scriptLoop=false;
  schedule.length=0;for(let i=0;i<count;i++)schedule.push({frame:i,start:i/mode4Fps});duration=seconds;
 }
 if(outputSize.outputWidth&&(shift.shiftProfile?(shift.shiftWidth!==outputSize.outputWidth||shift.shiftHeight!==outputSize.outputHeight):width*.5/height!==outputSize.outputWidth/outputSize.outputHeight))throw Error('TSLの出力比率と文字グリッドが一致しません');
 return {...shift,...outputSize,scriptLoop,waits,halftoneProfile,frames,schedule,duration,width,height,title:names.join(' / '),version:hdr[0],native16,mode4CellSize,mode4Cell60,mode4Cell120,mode4Fps,mode4Offsets};
}
export function tslFrameAt(data,seconds){
 let low=0,high=data.schedule.length;
 while(low+1<high){const mid=(low+high)>>1;if(data.schedule[mid].start<=seconds)low=mid;else high=mid;}
 return data.schedule[low].frame;
}
export function drawTSL(canvas,data,index,{cellWidth=data.native16?8:12,cellHeight=data.native16?16:24,fontSize=data.native16?16:20,foreground='#e3f4e8',background='#080d12'}={}){
 if(data.shiftProfile)return drawShiftGrid(canvas,data,index,{foreground,background});
 if(data.halftoneProfile)return drawHalftone(canvas,data,index,{foreground,background});
 if(data.mode4CellSize&&data.mode4CellSize!==60)return drawSmallGrid(canvas,data,index,{foreground,background});
 if(data.mode4Cell60)return draw60(canvas,data,index,{foreground,background});
 if(data.mode4Cell120)return drawMode4Grid(canvas,data,index,{foreground,background});
 assertTaslGlyphs(data.frames[index]);
 const cw=cellWidth,ch=cellHeight,w=Math.round(data.width*cw),h=Math.round(data.height*ch);
 if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;}
 const c=canvas.getContext('2d');c.fillStyle=background;c.fillRect(0,0,w,h);
 c.fillStyle=foreground;c.font=taslCanvasFont(fontSize);c.textBaseline='top';
 const lines=data.frames[index].split('\n');
 for(let y=0;y<Math.min(lines.length,data.height);y++){
  let x=0;
  for(const char of lines[y]){
   if(char==='\t'){x=(Math.floor(x/8)+1)*8;continue;}
   const n=char.codePointAt(0),columns=(n<=0x7f||(n>=0xff61&&n<=0xff9f))?1:2;
   if(x>=data.width)break;c.fillText(char,x*cw,y*ch,columns*cw);x+=columns;
  }
 }
}
