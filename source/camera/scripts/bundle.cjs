const esbuild=require('esbuild');
const fs=require('node:fs/promises');
// Bundling moves engine modules one level up. Resolve their resources at
// the original module location, including the path back to the font dir.
esbuild.build({
  entryPoints:['public/png-worker.js'],bundle:true,minify:true,format:'esm',
  platform:'browser',outfile:'public/png-compiled.js',legalComments:'eof',
  plugins:[{name:'camera-asset-paths',setup(build){
    build.onLoad({filter:/[\\/]public[\\/]engine[\\/][^\\/]+\.js$/},async ({path})=>({
      contents:(await fs.readFile(path,'utf8')).replaceAll('import.meta.url','new URL("./engine/", import.meta.url).href'),loader:'js'
    }));
  }}]
}).catch(e=>{console.error(e);process.exitCode=1});
