from pathlib import Path
import subprocess,sys
d=Path(__file__).resolve().parent
sdk=Path(sys.argv[1]).resolve()
c=sdk/'bin/clang++'
if c.with_suffix('.exe').exists():c=c.with_suffix('.exe')
flags=['-std=c++20','-O3','-DNDEBUG','-fno-exceptions','-fno-rtti','-mexec-model=reactor','-Wl,--strip-all','-Wl,-z,stack-size=2097152']+['-Wl,--export='+name for name in 'atlas setup state chars different detect clean match'.split()]
subprocess.run([c,*flags,'aa5.cpp','-o','aa5.wasm'],cwd=d,check=True)
