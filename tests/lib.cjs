const http=require('http'),fs=require('fs'),path=require('path'),{chromium}=require('playwright');
const root=process.cwd();
async function host(dir){
 const server=http.createServer((req,res)=>{
 let p=decodeURIComponent(new URL(req.url,'http://127.0.0.1').pathname);
 let file=p.startsWith('/fixture/')?path.join(root,'tests',p.slice(9)):path.join(dir,p.endsWith('/')?p+'index.html':p);
 if(!path.resolve(file).startsWith(root+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile()){res.writeHead(404);res.end();return;}
 const m={js:'text/javascript',mjs:'text/javascript',json:'application/json',webmanifest:'application/manifest+json',svg:'image/svg+xml',mp4:'video/mp4',html:'text/html',wasm:'application/wasm',css:'text/css',png:'image/png',otf:'font/otf'};
 res.setHeader('Content-Type',m[path.extname(file).slice(1)]||'application/octet-stream');
 res.setHeader('Cache-Control','no-cache');fs.createReadStream(file).pipe(res);
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 return {change:d=>dir=d,url:'http://127.0.0.1:'+server.address().port,server};
}
const browser=(gpu=false)=>chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true,args:['--no-first-run','--disable-background-networking','--disable-component-update',...(gpu?['--enable-unsafe-webgpu']:['--disable-gpu','--disable-features=WebGPU','--disable-dawn-features=allow_unsafe_apis'])]});
module.exports={browser,host,fs,path};


