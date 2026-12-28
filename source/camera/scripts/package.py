"""Package the complete source tree, static site, and test evidence for handoff."""
from pathlib import Path
import hashlib, json, subprocess, sys, zipfile

root = Path(__file__).resolve().parents[1]
destination = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else root / 'release'
destination.mkdir(parents=True, exist_ok=True)
source_list = root / 'SOURCE-FILES.json'
if source_list.exists():
    names = json.loads(source_list.read_text())
else:
    names = subprocess.check_output(['git','ls-files','-z'], cwd=root).decode().strip('\0').split('\0')
files = {name:(root/name).read_bytes() for name in names}
files['SOURCE-FILES.json'] = json.dumps(sorted(names), ensure_ascii=False, indent=2).encode()
def archive(name, items):
    with zipfile.ZipFile(destination/name,'w') as target:
        for path,data in sorted(items.items()):
            item=zipfile.ZipInfo(path, (2026,12,11,0,0,0))
            item.external_attr=0o100644<<16
            target.writestr(item,data,compress_type=zipfile.ZIP_DEFLATED,compresslevel=9)
    with zipfile.ZipFile(destination/name) as checked:
        assert checked.testzip() is None
        assert sorted(checked.namelist())==sorted(items)
    return name

site={'public/'+p.relative_to(root/'dist').as_posix():p.read_bytes() for p in (root/'dist').rglob('*') if p.is_file()}
site['vercel.json']=files['vercel.json']
assert site=={k:v for k,v in files.items() if k.startswith('public/') or k=='vercel.json'}
verification={k:v for k,v in files.items() if k.startswith(('reports/','docs/')) or k=='README.md'}
outputs=[archive('TASL-Camera-source.zip',files),archive('TASL-Camera-dist.zip',site),archive('TASL-Camera-verification.zip',verification)]
(destination/'SHA256SUMS.txt').write_text(''.join(hashlib.sha256((destination/n).read_bytes()).hexdigest()+'  '+n+'\n' for n in outputs))
