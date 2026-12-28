import {shiftEngine} from './shift-state.js';
import {shiftSizes} from './tsl-shift-grid.js';
import {paintEngine,paintSizes} from './paint-format.js';
import {MODE4_ENGINE} from './tsl-mode4-grid60.js';
// Persist small batches of converted ASCII frames. Source videos remain on-device
// and are never copied into IndexedDB (they can be up to 2 GiB).
const DB_NAME='pc98-tsl-checkpoint-v1',KEY='current';
const jobStore=job=>job.engineVersion===71020?'aa5':job.engineVersion===81020?'aa5paint':shiftSizes.some(cell=>job.engineVersion===shiftEngine(cell))?'shift':paintSizes.some(cell=>job.engineVersion===paintEngine(cell));
function openDb(paint){
 return new Promise((resolve,reject)=>{
  if(!('indexedDB' in globalThis)){reject(Error('IndexedDBを利用できません'));return;}
  const request=indexedDB.open((paint==='aa5'||paint==='aa5paint')?'pc98-tsl-'+paint+'-checkpoint-v1':paint==='shift'?'pc98-tsl-shift-checkpoint-v1':paint?'pc98-tsl-paint-checkpoint-v1':DB_NAME,2);
  request.onupgradeneeded=()=>{
   const db=request.result;
   if(!db.objectStoreNames.contains('job'))db.createObjectStore('job',{keyPath:'key'});
   if(!db.objectStoreNames.contains('chunks'))db.createObjectStore('chunks',{keyPath:'start'});
   if(!db.objectStoreNames.contains('state'))db.createObjectStore('state',{keyPath:'key'});
  };
  let blocked=false;
  request.onsuccess=()=>{if(blocked)request.result.close();else resolve(request.result);};
  request.onerror=()=>reject(request.error||Error('保存領域を開けません'));
  request.onblocked=()=>{blocked=true;reject(Error('別のタブで保存領域を使用中です'));};
 });
}
async function transact(mode,enqueue,paint=false){
 const db=await openDb(paint);
 return new Promise((resolve,reject)=>{
  let value,done=false;
  const tx=db.transaction(['job','chunks','state'],mode);
  const fail=()=>{if(done)return;done=true;db.close();reject(tx.error||Error('途中保存に失敗しました'));};
  tx.onerror=fail;tx.onabort=fail;
  tx.oncomplete=()=>{if(done)return;done=true;db.close();resolve(value);};
  try{enqueue(tx,result=>{value=result;});}catch(e){tx.abort();if(!done){done=true;db.close();reject(e);}}
 });
}
export function fileIdentity(file){
 // Android file pickers may assign a fresh lastModified when reopening the same video.
 // SHA-256 samples are checked before any saved frames are actually reused.
 return JSON.stringify([file.name,file.size]);
}
export async function fingerprint(file){
 // Matching names/timestamps are not sufficient when a video has been replaced.
 const n=Math.min(65536,file.size);
 const first=new Uint8Array(await file.slice(0,n).arrayBuffer());
 const middle=new Uint8Array(await file.slice(Math.max(0,Math.floor(file.size/2)-Math.floor(n/2)),Math.floor(file.size/2)+Math.ceil(n/2)).arrayBuffer());
 const last=new Uint8Array(await file.slice(Math.max(0,file.size-n)).arrayBuffer());
 const sample=new Uint8Array(first.length+middle.length+last.length);
 sample.set(first);sample.set(middle,first.length);sample.set(last,first.length+middle.length);
 const hash=new Uint8Array(await crypto.subtle.digest('SHA-256',sample));
 return [...hash].map(x=>x.toString(16).padStart(2,'0')).join('');
}
function summary(paint){
 return transact('readonly',(tx,set)=>{
  tx.objectStore('job').get(KEY).onsuccess=e=>set(e.target.result||null);
 },paint);
}
export async function readCheckpointSummary(identity){
 const jobs=await Promise.all([summary(false),summary(true),summary('shift'),summary('aa5'),summary('aa5paint')]);
 return jobs.filter(job=>job&&(!identity||identity===job.identity)).sort((a,b)=>(b.updatedAt??b.createdAt)-(a.updatedAt??a.createdAt))[0]??null;
}
export function readCheckpoint(signature,paint=false){
 return transact('readonly',(tx,set)=>{
  // Check the signature before loading large chunks, in the same snapshot.
  tx.objectStore('job').get(KEY).onsuccess=event=>{
   const job=event.target.result;
   if(!job||(signature!==undefined&&job.signature!==signature)){set(null);return;}
   const result={job,chunks:[],qualityState:null};
   set(result);
   // WebKit can otherwise keep two full copies of a long job until getAll() returns.
   tx.objectStore('chunks').openCursor().onsuccess=event=>{
    const cursor=event.target.result;if(!cursor)return;
    const chunk=cursor.value;
    if(chunk.bytes instanceof ArrayBuffer){
     const {bytes,...metadata}=chunk;
     result.chunks.push({...metadata,blob:new Blob([bytes],{type:'application/octet-stream'})});
    }else result.chunks.push(chunk);
    cursor.continue();
   };
   tx.objectStore('state').get(KEY).onsuccess=event=>{
    result.qualityState=event.target.result?.value??null;
   };
  };
 },paint);
}
export function beginCheckpoint(job){
 return transact('readwrite',tx=>{
  tx.objectStore('chunks').clear();tx.objectStore('state').clear();
  tx.objectStore('job').put({...job,key:KEY,done:0});
 },jobStore(job));
}
export async function appendCheckpoint(job,start,parts,qualityState=null){
 if(!parts.length)return;
 // Mode 4 uses ArrayBuffer storage: WebKit can reject Blob writes to IndexedDB.
 // Materialize before opening the transaction; older checkpoints remain readable.
 const blob=new Blob(parts,{type:'application/octet-stream'});
 const payload={bytes:await blob.arrayBuffer()};
 return transact('readwrite',tx=>{
  const store=tx.objectStore('job');
  store.get(KEY).onsuccess=e=>{
   const active=e.target.result;
   if(!active||active.id!==job.id||active.done!==start){tx.abort();return;}
   tx.objectStore('chunks').put({start,count:parts.length,...payload,mode4Offsets:parts.map(p=>p.mode4Offsets??null)});
   if(qualityState)tx.objectStore('state').put({key:KEY,value:qualityState});
   store.put({...active,done:start+parts.length,updatedAt:Date.now()});
  };
 },jobStore(job));
}
export function deleteCheckpoint(){
 return transact('readwrite',tx=>{
  tx.objectStore('chunks').clear();tx.objectStore('state').clear();tx.objectStore('job').delete(KEY);
 });
}
