import {record} from './files.js';
import {pngBlob} from './png.js';

const key = name => 'download/'+name;
let tail=Promise.resolve(), armed;
const held=new Map();
const inFlight=new Set();
export async function pendingDownloads() {
  const keys=await record('settings','readonly',s=>s.getAllKeys(IDBKeyRange.bound('download/','download/\uffff')));
  return [...new Set([...keys.map(k=>k.slice(9)),...held.keys()])].filter(name=>!inFlight.has(name)).sort();
}
export function checkDownloadWorker() {
  const target=navigator.serviceWorker?.controller;
  armed=undefined;
  if (!target) return;
  const channel=new MessageChannel();
  const timer=setTimeout(()=>channel.port1.close(),3000);
  channel.port1.onmessage=()=>{
    clearTimeout(timer);channel.port1.close();
    if (navigator.serviceWorker.controller===target) armed=target;
  };
  target.postMessage({type:'camera-download-support'},[channel.port2]);
}
function clickDownload(href,name){
  const a=document.createElement('a');a.download=name;a.href=href;
  document.body.append(a);a.click();a.remove();
}
export function startDownload(name, shot, onError, onDone, onStage) {
  if(inFlight.has(name)) return;
  inFlight.add(name);
  let settled = false;
  const stage = value => { if (!settled) onStage?.(value); };
  if(shot)held.set(name,shot);
  const stored=held.has(name) ? record('settings','readwrite',s=>s.put(held.get(name),key(name))).then(()=>held.delete(name)) : Promise.resolve();
  stored.catch(()=>{});
  const work=tail.then(async()=>{
    await stored;
    const job=await record('settings','readonly',s=>s.get(key(name)));
    if(job.encoded){
      stage('saving');
      return new Blob([job.encoded],{type:'image/png'});
    }
    const blob=await pngBlob(job, stage);
    stage('saving');
    const encoded=await blob.arrayBuffer();
    await record('settings','readwrite',s=>s.put({filename:name,encoded},key(name)));
    return blob;
  });
  tail=work.then(()=>{},()=>{});
  const fail=()=>{
    if(settled)return;
    settled=true;inFlight.delete(name);onError();
  };
  const done=async()=>{
    if(settled)return;
    try {await record('settings','readwrite',s=>s.delete(key(name)));settled=true;inFlight.delete(name);onDone();}
    catch {fail();}
  };
  const controller=navigator.serviceWorker?.controller;
  if (controller && controller===armed) {
    const frame=document.createElement('iframe');frame.hidden=true;frame.title='写真の保存';
    const channel=new MessageChannel();
    channel.port1.onmessage=async({data})=>{
      if(data==='read'){
        try {channel.port1.postMessage({blob:await work});}
        catch {channel.port1.postMessage({error:true});fail();}
      }else{
        channel.port1.close();setTimeout(()=>frame.remove(),1000);
        if(data==='received')void done();else fail();
      }
    };
    work.catch(fail);
    try {
      controller.postMessage({type:'camera-download',name},[channel.port2]);
      // The browser receives the download gesture before conversion begins.
      frame.src=new URL('./saved/'+name,import.meta.url);document.body.append(frame);
    } catch {
      channel.port1.close();frame.remove();fail();
    }
  } else {
    // Browsers without an active download worker use the normal blob downloader.
    work.then(blob=>{
      const url=URL.createObjectURL(blob);try{clickDownload(url,name);}finally{setTimeout(()=>URL.revokeObjectURL(url),60000);}
      return done();
    }).catch(fail);
  }
}
