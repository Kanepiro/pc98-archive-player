// One-use, same-origin download URL. Only an initiating app window has the
// matching port. The URL never points at the server or contains image data.
const tickets=new Map();
function ticket(name) {
  if(tickets.has(name))return tickets.get(name);
  let supply;
  const promise=new Promise(resolve=>{supply=resolve;});
  const item={promise,supply};
  const timer=setTimeout(()=>{item.port?.postMessage('expired');supply(null);tickets.delete(name);},30000);
  item.clear=()=>clearTimeout(timer);
  tickets.set(name,item);return item;
}
const validName=/^TASL-[A-Za-z0-9.-]+\.png$/;
self.addEventListener('message',event=>{
  const {type,name}=event.data||{},port=event.ports[0];
  if(!port)return;
  if(type==='camera-download-support'){port.postMessage(true);return;}
  if(type==='camera-download' && validName.test(name)){
    const item=ticket(name);item.port=port;item.supply(port);
  }
});
self.addEventListener('fetch',event=>{
  const url=new URL(event.request.url),prefix=new URL('./saved/',self.registration.scope);
  if(event.request.method!=='GET'||url.origin!==prefix.origin||!url.pathname.startsWith(prefix.pathname))return;
  const name=url.pathname.slice(prefix.pathname.length);
  if(!validName.test(name))return;
  event.respondWith((async()=>{
    const item=ticket(name),port=await item.promise;item.clear();tickets.delete(name);
    if(!port)return Response.error();
    try {
      const blob=await new Promise((resolve,reject)=>{
        const timer=setTimeout(()=>reject(Error('timeout')),300000);
        port.onmessage=({data})=>{clearTimeout(timer);data.blob?resolve(data.blob):reject(Error('PNG'));};
        port.postMessage('read');
      });
      const response=new Response(blob,{headers:{'Content-Type':'image/png','Content-Length':String(blob.size),
        'Content-Disposition':'attachment; filename="'+name+'"','Cache-Control':'no-store'}});
      port.postMessage('received');return response;
    }catch{port.postMessage('failed');return Response.error();}
    finally{port.close();}
  })());
});
