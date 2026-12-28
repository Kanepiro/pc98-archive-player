import subprocess as sp,os,sys,time,urllib.request as url,pathlib as pl
P=pl.Path
label=sys.argv[2]
run=P("qa/check/TASL-PC-Boost" if label=="final"else "qa/win-"+label+"-auto/TASL-PC-Boost").resolve()
kind=sys.argv[1]
env={**os.environ,'TASL_NO_BROWSER':'1','TASL_BOOST_DATA_DIR':str((run.parent/('scratch-cli-'+kind)).resolve()),'TASL_BOOST_PORT':'39503' if kind=='auto'else'39504','PYTHONDONTWRITEBYTECODE':'1'}
base='http://127.0.0.1:'+env['TASL_BOOST_PORT']
child=sp.Popen([run/'runtime/python.exe',run/'python-source/launch_grid120.py'],cwd=run,env=env,creationflags=sp.CREATE_NO_WINDOW)
for i in range(180):
 try:
  with url.urlopen(base+'/',timeout=8) as f:
   print('Started headless',f.status,len(f.read()),flush=True);break
 except Exception:
  if child.poll()!=None:raise RuntimeError('launcher ended')
  time.sleep(.4)
else:raise RuntimeError('startup failed')
keeper=sp.Popen(['node','tests/hold.cjs',base],stdin=sp.PIPE,stdout=sp.PIPE,text=True)
assert keeper.stdout.readline().strip()=='ready'
failed=0
try:
 modes={'base':'123456','snap':'78','final':'12345678'}[label]
 failed+=sp.run(['node','tests/endtoend.cjs',label,modes,'windows',base],timeout=1100).returncode
finally:
 keeper.stdin.close();keeper.wait(timeout=50);print('normal exit',child.wait(timeout=98))
sys.exit(failed)
