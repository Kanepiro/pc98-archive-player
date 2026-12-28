import {dotFillLevel} from './paint-dot-fill.js';

const shadeThresholds=[85,120,155];
export function dot(a,b){let sum=0;for(let i=0;i<a.length;i++)sum+=a[i]*b[i];return sum;}
// Two edge responses on opposite sides of a narrow pen line often fall in
// the same cell. A consistent centre across six slices is a single stroke.
function straightStroke(mask){
 for(const vertical of [false,true]){
  let count=0,sum=0,squares=0;
  for(let major=0;major<8;major++){
   let mass=0,moment=0,first=8,last=-1;
   for(let minor=0;minor<8;minor++){
    const v=mask[vertical?minor+major*8:major+minor*8];
    if(v>.20){mass+=v;moment+=v*minor;first=Math.min(first,minor);last=minor;}
   }
   if(mass>.3&&last-first<=6){const mid=moment/mass;sum+=mid;squares+=mid*mid;count++;}
  }
  if(count>=7&&squares/count-(sum/count)**2<.18){
   const center=sum/count;
   for(let j=0;j<64;j++){
    const transverse=vertical?j%8:j>>3;
    mask[j]=Math.max(0,1-Math.abs(transverse-center)/1.15);
   }
   return vertical?'v':'h';
  }
 }
 return '';
}
// Surface-only passes need edge responses only on candidate cells. The one-cell
// halo provides every neighbour read by non-maximum suppression across a seam.
function withNeighbours(active,cols,rows){
 const halo=new Uint8Array(active.length);
 for(let c=0;c<active.length;c++)if(active[c]){
  const x=c%cols,y=Math.floor(c/cols);
  for(let r=Math.max(0,y-1);r<=Math.min(rows-1,y+1);r++)
   halo.fill(1,r*cols+Math.max(0,x-1),r*cols+Math.min(cols,x+2));
 }
 return halo;
}
function strokeField(gray,w,h,active){
 const cols=w/8,halo=active&&withNeighbours(active,cols,h/8),directions=[1,w,w-1,w+1];
 const mag=new Float32Array(w*h),ridge=new Float32Array(w*h),dir=new Int32Array(w*h),ink=new Float32Array(w*h);
 for(let y=1;y<h-1;y++)for(let x=1;x<w-1;x++){
  if(halo&&!halo[(y>>3)*cols+(x>>3)]){x|=7;continue;}
  const i=y*w+x,dx=(gray[i+1]-gray[i-1])*.5,dy=(gray[i+w]-gray[i-w])*.5;
  mag[i]=Math.sqrt(dx*dx+dy*dy);
  dir[i]=Math.abs(dx)>2.4*Math.abs(dy)?1:Math.abs(dy)>2.4*Math.abs(dx)?w:dx*dy>0?w+1:w-1;
  // A dark pen stroke flanked by two lighter samples has one centre.
  let peak=0;for(const s of directions){
   const a=gray[i-s],b=gray[i+s];
   peak=Math.max(peak,Math.min(a,b)-gray[i]);
   if(x>=2&&x<w-2&&y>=2&&y<h-2&&gray[i]<=a+2&&gray[i]<b+2)
    peak=Math.max(peak,.82*(Math.min(gray[i-2*s],gray[i+2*s])-gray[i]));
  }
  ridge[i]=peak;
 }
 for(let y=1;y<h-1;y++)for(let x=1;x<w-1;x++){
  if(active&&!active[(y>>3)*cols+(x>>3)]){x|=7;continue;}
  const i=y*w+x,s=dir[i],m=mag[i];
  const edge=m>=mag[i-s]&&m>mag[i+s]?m:0;
  const strength=Math.max(ridge[i],edge*((ridge[i-s]+ridge[i+s])>edge?.38:1));
  ink[i]=Math.min(1,Math.max(0,(strength-7)/35));
 }
 return ink;
}
function toneTiles(gray,cols,rows){
 const w=cols*8,tiles=[];
 for(let c=0;c<cols*rows;c++){
  const start=Math.floor(c/cols)*8*w+(c%cols)*8,signature=new Uint8Array(16);
  let sum=0;
  for(let y=0;y<8;y+=2)for(let x=0;x<8;x+=2){
   const p=start+y*w+x,box=gray[p]+gray[p+1]+gray[p+w]+gray[p+w+1];
   signature[(y>>1)*4+(x>>1)]=(box+2)>>2;sum+=box;
  }
  tiles.push({level:sum/64,signature,norm:Infinity});
 }
 return tiles;
}
function measureStroke(target,ink,w,start,contours){
 const tile=new Float32Array(64);
 for(let y=0;y<8;y++)for(let x=0;x<8;x++)tile[y*8+x]=ink[start+y*w+x];
 // Every straightened ribbon has norm above the surface gate, so strong
 // strokes in the surface-only path need no further straight-line test.
 if(!contours){target.norm=Math.sqrt(dot(tile,tile));if(target.norm>=1.5)return;}
 const straight=straightStroke(tile);
 target.norm=Math.sqrt(dot(tile,tile));
 if(contours){target.straight=straight;target.tile=tile;}
}
function chooseShade(tiles,cols,rows){
 const rim=[];
 for(let c=0;c<tiles.length;c++)if(c<cols||c>=tiles.length-cols||c%cols===0||c%cols===cols-1)rim.push(tiles[c].level);
 rim.sort((a,b)=>a-b);
 const background=rim[rim.length>>1];
 // Grow the unpainted exterior through cells of similar tone. Gaps remain open.
 const outside=new Uint8Array(tiles.length),todo=[];
 const push=c=>{if(!outside[c]&&Math.abs(tiles[c].level-background)<36){outside[c]=1;todo.push(c);}};
 for(let y=0;y<rows;y++){push(y*cols);push(y*cols+cols-1);}
 for(let x=0;x<cols;x++){push(x);push(tiles.length-cols+x);}
 for(let j=0;j<todo.length;j++){
  const c=todo[j];if(c%cols)push(c-1);if(c%cols<cols-1)push(c+1);if(c>=cols)push(c-cols);if(c+cols<tiles.length)push(c+cols);
 }
 return tiles.map((t,c)=>outside[c]?0:background>=90?background-t.level:t.level-background);
}
function difference(a,b,offset=0){let sum=0;for(let i=0;i<16;i++)sum+=Math.abs(a[i]-b[offset+i]);return sum/16;}
export function motionPrior(tiles,previous,c,cols){
 if(!previous)return null;
 let best=Infinity,from=c;
 for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){
  const x=c%cols+dx,k=c+dy*cols+dx;if(x<0||x>=cols||k<0||k>=tiles.length)continue;
  const score=difference(tiles[c].signature,previous.signatures,k*16)+3*(Math.abs(dx)+Math.abs(dy));
  if(score<best){best=score;from=k;}
 }
 return best<21?{id:previous.ids?.[from],fillLevel:previous.fillLevels[from],weight:.105*(1-best/21)}:null;
}

export function surfaceTone(tile,shade,prior){
 return tile.norm<1.5&&shade>56?dotFillLevel(shade,shadeThresholds,prior?.fillLevel):0;
}

export function analyzeSurface(gray,cols,rows,o,history,scene,contours=false,outlineChars=null){
 if(gray.length!==cols*rows*64)throw Error('面判定の輝度寸法が一致しません');
 if((o.contrast??1)!==1||(o.brightness??0)!==0||(o.gamma??1)!==1){
  const lut=Uint8Array.from({length:256},(_,i)=>Math.round(255*Math.pow(Math.min(1,Math.max(0,((i-127.5)*(o.contrast??1)+127.5+(o.brightness??0)*2.55)/255)),o.gamma??1)));
  gray=gray.map(v=>lut[v]);
 }
 const tiles=toneTiles(gray,cols,rows),shades=chooseShade(tiles,cols,rows);
 const active=contours?null:Uint8Array.from(shades,(shade,c)=>shade>56&&(!outlineChars||outlineChars[c]==='　'));
 if(!active||active.some(Boolean)){
  const w=cols*8,ink=strokeField(gray,w,rows*8,active);
  for(let c=0;c<tiles.length;c++)if(!active||active[c])
   measureStroke(tiles[c],ink,w,Math.floor(c/cols)*8*w+(c%cols)*8,contours);
 }
  if(history&&(history.cols!==cols||history.rows!==rows||history.signatures?.length!==tiles.length*16))history=null;
  if(history){
   let delta=0,changed=0;
   for(let i=0;i<tiles.length;i++){const d=difference(tiles[i].signature,history.signatures,i*16);delta+=d;if(d>35)changed++;}
   if(delta>tiles.length*30||changed>tiles.length*.46||
    (scene!==undefined&&scene!==history.scene))history=null;
  }
 return {tiles,shades,history};
}
