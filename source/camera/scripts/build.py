"""Build the static distribution and an exhaustive, versioned offline asset list."""
from pathlib import Path
import hashlib, shutil, json, subprocess
root = Path(__file__).resolve().parents[1]
public = root/'public'
subprocess.run(['node',str(root/'scripts/bundle.cjs')],cwd=root,check=True)
assets = sorted(f.relative_to(public).as_posix() for f in public.rglob('*') if f.is_file() and f.name not in {'sw.js','LICENSE.txt','OFL.txt'})
digest = hashlib.sha256()
template = (root/'scripts/sw-template.js').read_text()
digest.update(template.encode())
for name in assets:
    digest.update(name.encode())
    digest.update((public/name).read_bytes())
(public/'sw.js').write_text(template.replace('CACHE_VERSION','v9-'+digest.hexdigest()[:12]).replace('ASSET_LIST',json.dumps(['./']+['./'+n for n in assets])))
shutil.copytree(public, root/'dist', dirs_exist_ok=True)
