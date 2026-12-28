import {paintOracle} from './paint-oracle.mjs';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
export const root=fileURLToPath(new URL('../',import.meta.url));
const types={'.js':'text/javascript','.mjs':'text/javascript','.html':'text/html','.css':'text/css','.otf':'font/otf','.png':'image/png','.wasm':'application/wasm','.webmanifest':'application/manifest+json','.json':'application/json'};
export async function serve(){
  const headers=JSON.parse(await readFile(resolve(root,'vercel.json'))).headers[0].headers;
  let app=resolve(root,'public'),unavailable=false;
  const server=createServer(async(req,res)=>{
    if(unavailable){res.writeHead(503).end();return;}
    const path=new URL(req.url,'http://localhost').pathname;
    if(path==='/lab'){res.setHeader('Content-Type','text/html');res.end('<!doctype html><title>Test</title>');return;}
    let folder=app, file=path.slice(1)||'index.html';
    if(path.startsWith('/ref/')){folder=resolve(process.env.PLAYER_CURRENT || '../pc98-archive-player','public');file=path.slice(5);}
    if(path.startsWith('/tests/')){folder=resolve(root,'tests');file=path.slice(7);}
    if(path==='/ref/camera-oracle.js'){
      res.setHeader('Content-Type','text/javascript');
      res.end(paintOracle(await readFile(resolve(folder,'paint-filter-worker.js'),'utf8')));return;
    }
    const target=resolve(folder,file);
    if(!target.startsWith(folder+sep)){res.writeHead(403).end();return;}
    try {
      const bytes=await readFile(target);
      for(const {key,value} of headers)res.setHeader(key,value);
      res.setHeader('Content-Type',types[extname(file)]||'application/octet-stream');
      res.setHeader('Cache-Control','no-store');res.end(bytes);
    }catch{res.writeHead(404).end();}
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  return {url:'http://127.0.0.1:'+server.address().port,close:()=>server.close(),unavailable:value=>{unavailable=value;},use:dir=>{app=resolve(dir);}};
}
