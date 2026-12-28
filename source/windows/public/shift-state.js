import {shiftSizes} from './tsl-shift-grid.js';

export const shiftBrushCounts=Object.freeze({"20":153,"30":150,"40":150,"60":173,"80":146,"100":145,"120":142});
export const shiftEngine=cell=>63000+cell;
export function validateShiftState(state,cell,cols,rows,brushCount){
 const p=state?.previous;
 if(!shiftSizes.includes(cell)||state?.engine!==shiftEngine(cell))throw Error('モード6の途中データの版が異なります');
 if(!Number.isInteger(cols)||cols<1||!Number.isInteger(rows)||rows<1||p?.cols!==cols||p?.rows!==rows||
    !(p.ids instanceof Uint16Array)||p.ids.length!==cols*rows||p.ids.some(id=>id>=brushCount)||
    !(p.signatures instanceof Uint8Array)||p.signatures.length!==cols*rows*16||
    !(p.fillLevels instanceof Uint8Array)||p.fillLevels.length!==cols*rows||p.fillLevels.some(level=>level>4))
  throw Error('モード6の履歴が不正です');
}
