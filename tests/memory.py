# Aggregate private committed bytes and working set for this one test process tree.
import subprocess,sys,os,ctypes as C,json,time
from ctypes import wintypes as W
from pathlib import Path as P
k=C.WinDLL("kernel32",use_last_error=True)
class Entry(C.Structure):
 _fields_=[('size',W.DWORD),('cnt',W.DWORD),('pid',W.DWORD),('heap',C.c_size_t),('module',W.DWORD),('threads',W.DWORD),('parent',W.DWORD),('priority',W.LONG),('flags',W.DWORD),('file',W.WCHAR*260)]
class Memory(C.Structure):
 _fields_=[('cb',W.DWORD),('faults',W.DWORD),*[(a,C.c_size_t)for a in 'peak ws qa qb qc qd page maxpage private'.split()]]
k.CreateToolhelp32Snapshot.restype=W.HANDLE;k.OpenProcess.restype=W.HANDLE
k.Process32FirstW.argtypes=k.Process32NextW.argtypes=[W.HANDLE,C.POINTER(Entry)]
k.CloseHandle.argtypes=[W.HANDLE]
read=k.K32GetProcessMemoryInfo;read.argtypes=[W.HANDLE,C.POINTER(Memory),W.DWORD]
def sample(pid):
 handle=k.CreateToolhelp32Snapshot(2,0)
 e=Entry();e.size=C.sizeof(e)
 tree={}
 try:
  ok=k.Process32FirstW(handle,C.byref(e))
  while ok:
   tree.setdefault(e.parent,[]).append(e.pid);ok=k.Process32NextW(handle,C.byref(e))
 finally:k.CloseHandle(handle)
 ws=pr=0;children=[pid];seen=set()
 for child in children:
  if child in seen:continue
  seen.add(child);children+=tree.get(child,[])
  h=k.OpenProcess(0x1010,False,child)
  if h:
   try:
    v=Memory();v.cb=C.sizeof(v)
    if read(h,C.byref(v),v.cb):ws+=v.ws;pr+=v.private
   finally:k.CloseHandle(h)
 return ws,pr
for label in (sys.argv[1:] or ['final','base','snap']):
 cmd=[sys.executable,'-X','utf8','-u','tests/wine2e.py','auto',label]
 proc=subprocess.Popen(cmd)
 started=time.monotonic();peak=[0,0];count=0
 while proc.poll()==None:
  peak=list(map(max,peak,sample(proc.pid)));count+=1;time.sleep(.25)
 result=dict(seconds=time.monotonic()-started,peakWorkingSet=peak[0],peakPrivate=peak[1],samples=count,exitCode=proc.returncode)
 P(f'qa/{label}-windows-memory.json').write_text(json.dumps(result,indent=2))
 print(label,result,flush=True)
