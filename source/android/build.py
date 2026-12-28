"""Build standalone test or release APK. Signing material must be kept outside the project."""
from pathlib import Path as P
import sys,os,subprocess as sp,zipfile,shutil,hashlib
d=P(__file__).resolve().parent
tool,work,out=[P(v).resolve()for v in sys.argv[1:4]]
jdk=next(p for p in tool.glob('jdk*') if p.is_dir())/'bin'
bt=tool/'android-15';android=tool/'android-35/android.jar'
v8=tool/'v8';jar=v8/'classes.jar'
assert hashlib.sha256((tool/'v8.aar').read_bytes()).hexdigest()=='bda7d7d020706b267e1d315fd8eb14707f3292be4092d2577af01493ebbbff6f'
if not jar.exists():zipfile.ZipFile(tool/'v8.aar').extractall(v8)
def run(*a):sp.run([str(x) for x in a],check=True,cwd=work)
for name in ['assets','classes','dex','res/drawable','lib']: (work/name).mkdir(parents=True,exist_ok=True)
shutil.copy(d.parent/'web/public/icon-192.png',work/'res/drawable/icon.png')
# aapt strips .gz and silently inflates its contents. Pass the GZIP
# table to the ZIP writer unmodified, then verify the packaged bytes.
payload=work/'engine-payload'
run('node',d/'bundle.cjs',payload)
shutil.copytree(payload,work/'assets',dirs_exist_ok=True,ignore=shutil.ignore_patterns('*.gz'))
shutil.copytree(d.parent/'guide',work/'assets/guide',dirs_exist_ok=True,ignore=shutil.ignore_patterns('camera.png'))
for n in ['LICENSE','LICENSE.v8','LICENSE.node']:shutil.copy(v8/'META-INF'/n,work/'assets'/('Javet-'+n+'.txt'))
shutil.copy(d.parent/'web/LICENSE',work/'assets/LICENSE.txt')
for abi in ['arm64-v8a','x86_64']:shutil.copytree(v8/'jni'/abi,work/'lib'/abi,dirs_exist_ok=True)
run(jdk/'javac.exe','-encoding','UTF-8','--release','8','-classpath',str(android)+os.pathsep+str(jar),'-d','classes',*d.glob('*.java'))
run(jdk/'jar.exe','cf','app.jar','-C','classes','.')
run(jdk/'java.exe','-cp',bt/'lib/d8.jar','com.android.tools.r8.D8','--release','--min-api','28','--lib',android,'--output','dex','app.jar',jar)
manifest=(d/'AndroidManifest.xml').read_text(encoding='utf8')
if os.getenv('TASL_PRODUCTION')=='1':
 manifest=manifest.replace('package="jp.tasl.converter.rc"','package="jp.tasl.converter"').replace('android:name=".','android:name="jp.tasl.converter.rc.').replace('変換 RC','変換')
elif os.getenv('TASL_UPGRADE_TEST')=='1':
 manifest=manifest.replace('305401','305400').replace('0.3.54-rc1','0.3.54-test')
(work/'AndroidManifest.xml').write_text(manifest,encoding='utf8')
run(bt/'aapt.exe','package','-f','-M','AndroidManifest.xml','-S','res','-A','assets','-I',os.path.relpath(android,work),'-F','unsigned.apk')
with zipfile.ZipFile(work/'unsigned.apk','a',compression=zipfile.ZIP_DEFLATED,compresslevel=3) as z:
 for f in payload.glob('*.gz'):z.write(f,'assets/'+f.name)
 for f in (work/'dex').glob('*.dex'):z.write(f,f.name)
 for f in (work/'lib').rglob('*.so'):z.write(f,f.relative_to(work).as_posix())
run(bt/'zipalign.exe','-f','-P','16','4','unsigned.apk','aligned.apk')
def verify_assets(package):
 with zipfile.ZipFile(package) as z:
  for f in payload.iterdir():
   if f.is_file() and z.read('assets/'+f.name)!=f.read_bytes():raise RuntimeError('APK asset mismatch: '+f.name)
  for abi in ['arm64-v8a','x86_64']:
   if not any(n.startswith('lib/'+abi+'/libjavet-') for n in z.namelist()):raise RuntimeError('missing Javet library')
  if len(z.namelist())!=len(set(z.namelist())):raise RuntimeError('duplicate APK entry')
verify_assets(work/'aligned.apk')
if os.getenv('TASL_CHECK_ONLY')=='1':
 print('Unsigned QA check only: all Android assets match');sys.exit(0)
apk=bt/'lib/apksigner.jar'
run(jdk/'java.exe','-jar',apk,'sign','--ks',os.environ['TASL_KEYSTORE'],'--ks-pass','env:TASL_STORE_PASSWORD','--v4-signing-enabled','false','--out',out,'aligned.apk')
run(jdk/'java.exe','-jar',apk,'verify','--verbose','--print-certs',out)
run(bt/'zipalign.exe','-c','-P','16','4',os.path.relpath(out,work))
verify_assets(out)
print(hashlib.sha256(out.read_bytes()).hexdigest(),out.name)
