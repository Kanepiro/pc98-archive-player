"""Package from a verified public runtime. No local settings or QA fixtures."""
from pathlib import Path as P
import subprocess,sys,shutil,hashlib,json,zipfile
d=P(__file__).resolve().parent
runtime,tool,out=[P(a).resolve()for a in sys.argv[1:4]]
tool=tool/'bin'
sha=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
assert sha(runtime)=='f9d9fe582c01f8834aaa82732e410cecde197a9befe8a75a0df391947a039076'
out.mkdir(parents=True,exist_ok=True)
root=out/'TASL-PC-Boost'
root.mkdir()
src=d/'native-boost'
with zipfile.ZipFile(runtime) as z:
 for i in z.infolist():
  rel=P(i.filename)
  if i.is_dir()or len(rel.parts)<2 or rel.parts[1] in ('app','TASL-PC-Boost.exe','SHA256SUMS.json','RELEASE-BUILD.json','はじめにお読みください.txt','README-RELEASE.txt'):continue
  z.extract(i,out)
subprocess.run([tool/'llvm-windres.exe','public-version.rc',out/'tasl.res.o'],cwd=src,check=True)
subprocess.run([tool/'clang++.exe','-std=c++17','-O3','-march=x86-64','-mtune=generic','-mno-avx','-ffp-contract=off','-static','-municode','-mwindows','grid120_launcher.cpp',out/'tasl.res.o','-o',root/'TASL-PC-Boost.exe'],cwd=src,check=True)
for name in ('mp4_native.py','audio_window.py'):
 shutil.copyfile(src/name,root/'python-source'/name)
dist=d/'dist'
for p in dist.rglob('*'):
 if not p.is_file():continue
 r=p.relative_to(dist)
 if r.parts[0]=='native-assets' and (r.parts[1] not in (dist/'index.html').read_text() or len(r.parts)>2 and r.parts[2]=='guide'):continue
 dest=root/'app'/r;dest.parent.mkdir(exist_ok=True,parents=True);shutil.copy(p,dest)
shutil.copytree(d.parent/'guide',root/'使い方ガイド')
(root/'はじめにお読みください.txt').write_text('''TASL Archive Player v0.3.54-rc2　Windows x64　未署名の公開テスト版
一部のMP4ファイルで音声の開始・終了位置がずれる不具合を修正しました。
ZIPを新しいフォルダーへすべて展開し、TASL-PC-Boost.exe を開きます。
起動後に表示されるブラウザーで「動画 → TSL」を開きます。
変換中はタブを閉じないでください。終了時はTASLのタブをすべて閉じます。
説明書は「使い方ガイド」の index.html です。旧版フォルダーを残してください。
ライセンスは app/LICENSE、app/licenses、app/MSED-LICENSE.txt と同梱の各通知をご覧ください。
''',encoding='utf-8-sig')
(root/'RELEASE-BUILD.json').write_text(json.dumps(dict(version='0.3.54-rc2',runtime='0.3.53',runtimeSHA256=sha(runtime),cpu='x86-64, no new AVX requirement',compiler=subprocess.check_output([tool/'clang++.exe','--version']).decode().splitlines()[0]),indent=2))
(root/'SHA256SUMS.json').write_text(json.dumps({p.relative_to(root).as_posix():sha(p) for p in root.rglob('*') if p.is_file()},ensure_ascii=False,indent=1))
target=out/'TASL-PC-Boost-v0.3.54-rc2-Windows-x64.zip'
with zipfile.ZipFile(target,'w',compression=zipfile.ZIP_DEFLATED,compresslevel=4) as z:
 for f in root.rglob('*'):
  if f.is_file():z.write(f,f.relative_to(out).as_posix())
print(sha(target),target.name)
