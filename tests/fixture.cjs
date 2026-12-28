const {browser,host,fs}=require('./lib.cjs');
(async()=>{
const b=await browser(),h=await host('base/web'),p=await b.newPage();
await p.goto(h.url+'/fixture/scene.svg');
const data=await p.evaluate(async()=>{const im=new Image();im.src='/fixture/scene.svg';await im.decode();let c=document.createElementNS('http://www.w3.org/1999/xhtml','canvas');c.width=1200;c.height=760;c.getContext('2d').drawImage(im,0,0);return c.toDataURL()});
fs.writeFileSync('tests/scene.png',Buffer.from(data.split(',')[1],'base64'));
await b.close();h.server.close();
})().catch(e=>{console.error(e);process.exit(1)})
