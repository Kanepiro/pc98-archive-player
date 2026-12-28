// Positive levels apply only after the converter has accepted a surface.
export const DOT_FILL='　・：‥…';

export function dotFillLevel(score,thresholds,previous=0){
 let level=1;
 for(const boundary of thresholds){
  // Hold either side of each threshold within six luminance units.
  const margin=previous===0?0:previous>level?-6:6;
  if(score<boundary+margin)break;
  level++;
 }
 return level;
}
