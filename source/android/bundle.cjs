const fs=require('fs'),path=require('path'),esbuild=require('esbuild');
const out=path.resolve(process.argv[2]),cam=path.resolve(__dirname,'../camera/public/engine');
fs.mkdirSync(out,{recursive:true});
esbuild.buildSync({entryPoints:[path.join(__dirname,'engine.js')],platform:'neutral',format:'iife',globalName:'TASL',bundle:true,outfile:path.join(out,'engine.js'),target:'es2020',define:{'import.meta.url':'"app:"'},banner:{js:'globalThis.performance={now:()=>Date.now()};globalThis.URL=class{constructor(s){this.href=s}};'}});
for(const n of ['aa5.wasm','mode4-atlas30.bin','shift-atlas20.bin','paint-features-20.gz','MSED-LICENSE.txt'])
 fs.copyFileSync(path.join(cam,n),path.join(out,n));
fs.copyFileSync(path.join(__dirname,'../guide/modes.json'),path.join(out,'modes.json'));
const ctx=require('vm').createContext({});
require('vm').runInContext(fs.readFileSync(path.join(out,'engine.js'),'utf8'),ctx);
fs.writeFileSync(path.join(out,'palette.txt'),ctx.TASL.palettes.join('\n'));


