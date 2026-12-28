let active;
const panel=()=>document.getElementById('tsl-load');
export function closeLoad(){
 active?.();
 panel().hidden=true;
}
export function progress(stage,value){
 const box=panel();
 box.hidden=false;
 box.querySelector('progress').value=value;
 box.querySelector('span').textContent=stage+' '+value+'%';
}
export function loadTSL(file){
 return new Promise((resolve,reject)=>{
  const worker=new Worker(new URL('./tsl-load-worker.js',import.meta.url),{type:'module'});
  const frames=[],positions=[];
  function finish(error,result){
   worker.terminate();
   active=null;
   if(error)reject(error);
   else resolve(result);
  }
  active=()=>finish(new DOMException('読み込みを中止しました','AbortError'));
  worker.onerror=e=>finish(Error(e.message||'TSLの読み込みに失敗しました'));
  worker.onmessageerror=()=>finish(Error('TSLデータの受信に失敗しました'));
  worker.onmessage=({data:m})=>{
   if(m.error)finish(Error(m.error));
   else if(m.frames){
    frames.push(...m.frames);
    if(m.positions)positions.push(...m.positions);
   }else if(m.data){
    finish(null,{bytes:m.bytes,data:{...m.data,frames,mode4Offsets:positions.length?positions:null}});
   }else progress(m.stage,m.value);
  };
  worker.postMessage(file);
 });
}
