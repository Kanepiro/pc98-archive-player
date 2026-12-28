"""Stateless per-frame 40-glyph matching. Cache immutable brushes and device buffers."""
import ctypes as ct
import struct
import threading
from pathlib import Path
import time

ROOT=Path(__file__).resolve().parents[1]
ASSETS=Path(__file__).resolve().parent / "shift-kernels"
P=ct.c_void_p
U=ct.c_uint
Z=ct.c_size_t
I=ct.c_int
ref=ct.byref


def function(dll,name,types,result=I):
    fn=getattr(dll,name)
    fn.argtypes=types
    fn.restype=result
    return fn


def check(code):
    if code:raise RuntimeError(f"GPU API error {code}")


class Cuda:
    def __init__(self,module="shift_match.ptx"):
        d=ct.WinDLL("nvcuda.dll")
        check(function(d,"cuInit",[U])(0))
        dev=I()
        check(function(d,"cuDeviceGet",[ct.POINTER(I),I])(ref(dev),0))
        self.ctx=P()
        check(function(d,"cuDevicePrimaryCtxRetain",[ct.POINTER(P),I])(ref(self.ctx),dev))
        self.enter=function(d,"cuCtxPushCurrent_v2",[P])
        self.pop=function(d,"cuCtxPopCurrent_v2",[ct.POINTER(P)])
        check(self.enter(self.ctx))
        try:
            self.mod=P()
            check(function(d,"cuModuleLoadData",[ct.POINTER(P),P])(ref(self.mod),(ASSETS/module).read_bytes()))
            self.get=function(d,"cuModuleGetFunction",[ct.POINTER(P),P,ct.c_char_p])
            self.create=function(d,"cuMemAlloc_v2",[ct.POINTER(P),Z])
            self.free=function(d,"cuMemFree_v2",[P])
            self.copy_in=function(d,"cuMemcpyHtoD_v2",[P,P,Z])
            self.copy_out=function(d,"cuMemcpyDtoH_v2",[P,P,Z])
            self.launch=function(d,"cuLaunchKernel",[P,U,U,U,U,U,U,U,P,P,P])
        finally:self.leave()

    def leave(self):
        ctx=P();check(self.pop(ref(ctx)))

    def alloc(self,n):
        buf=P();check(self.create(ref(buf),n));return buf

    def write(self,buf,data):check(self.copy_in(buf,data,len(data)))

    def read(self,buf,n):
        out=ct.create_string_buffer(n);check(self.copy_out(out,buf,n));return out.raw

    def kernel(self,name):
        k=P();check(self.get(ref(k),self.mod,name.encode()));return k

    def run(self,k,n,args):
        ptrs=(P*len(args))(*(ct.addressof(a) for a in args))
        check(self.launch(k,(n+63)//64,1,1,64,1,1,0,None,ptrs,None))


class OpenCL:
    def __init__(self):
        d=ct.WinDLL("OpenCL.dll");pp=ct.POINTER(P);pu=ct.POINTER(U);pi=ct.POINTER(I)
        platforms=(P*16)();count=U()
        check(function(d,"clGetPlatformIDs",[U,pp,pu])(16,platforms,ref(count)))
        getdev=function(d,"clGetDeviceIDs",[P,ct.c_ulonglong,U,pp,pu])
        gpu=P()
        for platform in platforms[:count.value]:
            if getdev(platform,4,1,ref(gpu),None)==0:break
        else:raise RuntimeError("OpenCL hardware GPU unavailable")
        err=I()
        self.ctx=function(d,"clCreateContext",[P,U,pp,P,P,pi],P)(None,1,ref(gpu),None,None,ref(err));check(err.value)
        self.queue=function(d,"clCreateCommandQueue",[P,P,ct.c_ulonglong,pi],P)(self.ctx,gpu,0,ref(err));check(err.value)
        source=ct.c_char_p((ASSETS/"shift_match.cl").read_bytes())
        self.program=function(d,"clCreateProgramWithSource",[P,U,ct.POINTER(ct.c_char_p),P,pi],P)(self.ctx,1,ref(source),None,ref(err));check(err.value)
        rc=function(d,"clBuildProgram",[P,U,pp,ct.c_char_p,P,P])(self.program,1,ref(gpu),b"-cl-std=CL1.2",None,None)
        if rc:
            b=ct.create_string_buffer(8192)
            function(d,"clGetProgramBuildInfo",[P,P,U,Z,P,P])(self.program,gpu,0x1183,len(b),b,None)
            raise RuntimeError(b.value.decode(errors="replace") or f"OpenCL build {rc}")
        self.create=function(d,"clCreateBuffer",[P,ct.c_ulonglong,Z,P,pi],P)
        self.free=function(d,"clReleaseMemObject",[P])
        self.get=function(d,"clCreateKernel",[P,ct.c_char_p,pi],P)
        self.setarg=function(d,"clSetKernelArg",[P,U,Z,P])
        self.launch=function(d,"clEnqueueNDRangeKernel",[P,P,U,P,ct.POINTER(Z),P,U,P,P])
        transfer=[P,P,U,Z,Z,P,U,P,P]
        self.copy_in=function(d,"clEnqueueWriteBuffer",transfer)
        self.copy_out=function(d,"clEnqueueReadBuffer",transfer)
        self.enter=lambda ctx:0
        self.leave=lambda:None

    def alloc(self,n):
        err=I();p=self.create(self.ctx,1,n,None,ref(err));check(err.value);return P(p)

    def write(self,b,data):check(self.copy_in(self.queue,b,1,0,len(data),data,0,None,None))

    def read(self,b,n):
        out=ct.create_string_buffer(n);check(self.copy_out(self.queue,b,1,0,n,out,0,None,None));return out.raw

    def kernel(self,name):
        err=I();k=self.get(self.program,name.encode(),ref(err));check(err.value);return k

    def run(self,k,n,args):
        for i,a in enumerate(args):check(self.setarg(k,i,ct.sizeof(a),ref(a)))
        check(self.launch(self.queue,k,1,None,ref(Z(n)),None,0,None,None))


class Matcher:
    def __init__(self,device):
        self.gpu=device
        self.buffers={}
        self.kernels={}
        self.brushes={}

    def frame(self,body,cols,rows,cell,paint,prior):
        dev=self.gpu;n=cols*rows
        check(dev.enter(dev.ctx))
        try:
            for name in ("gradients","describe","clearHistogram","regionStats","regions","candidates","solveRows"):
                if name not in self.kernels:self.kernels[name]=dev.kernel(name)
            def alloc(name,size):
                b=self.buffers.get(name)
                if not b or b[1]<size:
                    if b:check(dev.free(b[0]));del self.buffers[name]
                    b=(dev.alloc(size),size);self.buffers[name]=b
                return b[0]
            arrays={}
            offset=24
            for name,size in (("lut",256),("gray",64*n),("allowed",n),("oldFill",n),("oldSig",16*n),("oldIds",4*n)):
                buf=arrays[name]=alloc(name,size);dev.write(buf,body[offset:offset+size]);offset+=size
            for name,size in (("mag",256*n),("ridge",256*n),("dir",256*n),("tiles",368*n),("signatures",16*n),
                    ("outside",4*n),("queue",4*n),("hist",16451*4),("state",8),("lists",80*n),
                    ("chosen",4*n),("fill",n),("back",6*cols)):
                arrays[name]=alloc(name,size)
            if cell not in self.brushes:
                data=(ASSETS/f"brush-{cell}.bin").read_bytes()
                buf=dev.alloc(len(data));dev.write(buf,data);self.brushes[cell]=(buf,len(data)//376)
            arrays["brushes"],brush_count=self.brushes[cell]
            def launch(name,size,*args):
                dev.run(self.kernels[name],size,[I(a) if type(a) is int else arrays[a] for a in args])
            launch("gradients",64*n,cols*8,rows*8,"gray","lut","mag","ridge","dir")
            launch("describe",n,cols,rows,paint,"gray","lut","mag","ridge","dir","tiles","signatures")
            launch("clearHistogram",16451,"hist")
            launch("regionStats",n,cols,rows,prior,"tiles","signatures","oldSig","outside","hist")
            launch("regions",1,cols,rows,prior,"tiles","outside","queue","hist","state")
            launch("candidates",n,cols,rows,paint,brush_count,"brushes","tiles","outside","state","signatures","oldSig","oldFill","oldIds","allowed","lists","chosen","fill")
            if not paint:
                for direction in (0,1):
                    for begin in range(0,rows,4):
                        launch("solveRows",1,cols,rows,direction,begin,"tiles","brushes","lists","chosen","back")
            return (dev.read(arrays["state"],8)+dev.read(arrays["signatures"],16*n)+dev.read(arrays["fill"],n)
                    +(b"" if paint else dev.read(arrays["chosen"],4*n)))
        finally:dev.leave()


lock=threading.Lock()
devices={}
def handle(handler,backend):
    try:
        length=int(handler.headers.get("Content-Length",0))
        if not 280<length<=280+86*256*256:raise ValueError("Invalid matching payload size")
        body=handler.rfile.read(length)
        cols,rows,cell,paint,prior,version=struct.unpack_from("<6I",body)
        if (not 1<=cols<=256 or not 1<=rows<=256 or cell not in (20,30,40,60,80,100,120)
                or paint!=0 or prior>1 or version!=1 or len(body)!=280+86*cols*rows):
            raise ValueError("Invalid matching geometry")
        with lock:
            if backend not in devices:devices[backend]=Matcher(Cuda() if backend=="cuda" else OpenCL())
            result=devices[backend].frame(body,cols,rows,cell,paint,prior)
        return handler.response(200,result,"application/octet-stream")
    except Exception as e:return handler.response(503,{"error":str(e)[:500]})

