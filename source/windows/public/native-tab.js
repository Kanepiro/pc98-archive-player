// One random identity per document, including duplicated tabs.
export const tabId = Array.from(crypto.getRandomValues(new Uint8Array(16)),
 b=>b.toString(16).padStart(2,'0')).join('');
let socket, retry, away=false, failures=0, instance;
async function identify(){
 // An old tab must not keep a newly launched server on the same port alive.
 const response=await fetch('/api/instance',{cache:'no-store'});
 if(!response.ok)throw Error('Host unavailable');
 return (await response.json()).id;
}
function retryLater(){
 if(!away && ++failures<=5)retry=setTimeout(connect,750);
}
let checking=false;
async function connect(){
 if(away||socket||checking)return;
 checking=true;
 try{
  const id=await identify();
  if(away||!id||(instance&&instance!==id))return;
  instance=id;
 }catch{retryLater();return;}
 finally{checking=false;}
 const current=socket=new WebSocket('ws://'+location.host+'/api/tab/'+tabId);
 current.onopen=()=>{failures=0;};
 current.onclose=()=>{
  if(current!==socket)return;
  socket=null;
  retryLater();
 };
}
window.addEventListener('pagehide',()=>{
 away=true;
 clearTimeout(retry);
 const current=socket;
 socket=null;
 current?.close();
});
window.addEventListener('pageshow',()=>{away=false;failures=0;clearTimeout(retry);connect();});
connect();
