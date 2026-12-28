import subprocess as sp,os,sys,time,urllib.request as url,pathlib as pl,shutil
P=pl.Path
label=sys.argv[1];kind=sys.argv[2] if len(sys.argv)>2 else 'auto'
isbase=label=='base'
run=P(sys.argv[3]) if len(sys.argv)>3 else P('qa/win-'+label+'-'+kind)/'TASL-PC-Boost'
env={**os.environ,'TASL_NO_BROWSER':'1','TASL_BOOST_DATA_DIR':str((run.parent/'scratch').resolve()),'TASL_BOOST_PORT':str({'base':39471,'snap':39472,'fast':39473,'final':39474}.get(label,39475)+(10 if kind=='cpu' else 0))}
if not run.exists():
 shutil.copytree('base/win/TASL-PC-Boost',run,ignore=shutil.ignore_patterns('app'))
 shutil.copytree({'base':'base/win/TASL-PC-Boost/app','snap':'snap/windows'}.get(label,'source/windows/dist'),run/'app')
exe=run/'TASL-PC-Boost.exe'
child=sp.Popen([exe.resolve()],env=env,cwd=run,creationflags=sp.CREATE_NO_WINDOW)
base='http://127.0.0.1:'+env['TASL_BOOST_PORT']
for i in range(120):
 try:
  with url.urlopen(base+'/') as f:
   print('Started',exe,f.status,len(f.read()),flush=True);break
 except Exception:
  if child.poll()!=None:raise RuntimeError('launcher ended')
  time.sleep(.25)
else:raise RuntimeError('startup failed')
failed=0
if label=='final' and kind=='auto':
 failed+=sp.run(['node','tests/dual.cjs','windows',base],timeout=450).returncode
for file in ['anime','live']:
 args=['node','tests/run.cjs',label,'windows',file,('123456' if isbase else '78' if label=='snap' else '12345678'),'2',base,kind]
 r=sp.run(args)
 failed+=r.returncode
 if label=='final' and kind=='auto':
  failed+=sp.run(['node','tests/run.cjs','oracle','windows',file,'78','1',base,kind]).returncode
 if child.poll()!=None:break
try:print('exit',child.wait(timeout=98),flush=True)
except sp.TimeoutExpired:print('still running')
sys.exit(failed)

