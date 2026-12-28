// CP932 codes in shiftIds order, including the fullwidth space.
const paintCodes=[33951,33148,33104,33105,33115,37873,33952,33122,33417,33420,33118,33119,33645,33106,36972,38058,33129,33130,33244,33461,33474,33453,33953,33954,33956,33955,33224,33225,33179,33214,33215,33101,33100,33120,33093,33094,33124,33123,33095,33088];
import {shiftGrid,shiftIds} from './tsl-shift-grid.js';

export const paintSizes=Object.freeze([20,30,40,60]);
export const usesDotPalette=mode=>mode==='paint'||mode==='shift'||mode==='aa5'||mode==='aa5paint';
export const isContourMode=mode=>mode==='artisan'||usesDotPalette(mode);
// Separate persisted jobs and filter state from every previous public and home engine.
export const paintEngine=cell=>55000+cell;
export function validatePaintState(state,cell,cols,rows){
 const p=state?.previous;
 if(state?.engine!==paintEngine(cell))throw Error('モード5の途中データの版が異なります');
 if(!p||p.cols!==cols||p.rows!==rows||!Number.isInteger(cols)||cols<1||!Number.isInteger(rows)||rows<1||
    !(p.fillLevels instanceof Uint8Array)||p.fillLevels.length!==cols*rows||p.fillLevels.some(level=>level>4)||
    !(p.signatures instanceof Uint8Array)||p.signatures.length!==cols*rows*16)throw Error('モード5の途中データが不正です');
}
export function paintGrid(w,h,cell){
 if(!paintSizes.includes(cell))throw Error('モード5のセルサイズが不正です');
 const grid=shiftGrid(w,h,cell);
 return {...grid,shiftWidth:grid.pixelWidth,shiftHeight:grid.pixelHeight};
}
export function encodeShiftFrame(lines) {
 const bytes=new Uint8Array(lines.reduce((sum,row)=>sum+row.length*2+2,3));let i=0;
 for(const row of lines){
  for(const c of row){const code=paintCodes[shiftIds.get(c)];if(code===undefined)throw Error('モード5の指定外文字');bytes[i++]=code>>8;bytes[i++]=code&255;}
  bytes[i++]=13;bytes[i++]=10;
 }
 bytes.set([12,13,10],i);return bytes;
}
