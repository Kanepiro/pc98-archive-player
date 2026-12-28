"""Windows-native GPU host: DirectCompute image analysis and whole-frame layout,
DirectML source-model inference, and native GPU raster/NV12 plus NVENC.
CPU is retained for host control, serialization, I/O, and failed GPU stages.
"""
import hashlib
import json
import math
import mimetypes
import os
import re
import secrets
import shutil
import subprocess
import sys
import threading
import struct
import atexit
import webbrowser
from dataclasses import dataclass, field
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit, unquote
from base64 import urlsafe_b64decode
from lifetime import Lifetime
import mp4_native
from gpu_metrics import RunMetrics
from fullgpu_bridge import ContourGpuClient, ModesGpuClient, Grid120GpuClient
from resident_bridge import ResidentFullGpuClient
from portable_bridge import PortableClient
from ultimate_small_bridge import SmallUltimateClient
from resident_modes import ResidentModesClient

HOST = "127.0.0.1"
PORT = int(os.getenv("TASL_BOOST_PORT", "39083"))
ROOT = (Path(sys.executable).resolve().parent if getattr(sys, "frozen", False)
        else Path(__file__).resolve().parent)
WEB_ROOT = ROOT / "app" if (ROOT / "app" / "index.html").is_file() else ROOT.parent / "dist"
DATA = Path(os.getenv("TASL_BOOST_DATA_DIR") or (
    Path(os.getenv("LOCALAPPDATA") or Path.home() / ".cache") / "TASL-Faithful-Boost"))
DATA.mkdir(parents=True, exist_ok=True)
METRICS = RunMetrics(DATA)
MAX_SCORE_REQUEST = 64 * 1024 * 1024
MAX_VIDEO = 2 * 1024 ** 3
MAX_TSL = 256 * 1024 ** 2
JOBS = {}
LOCK = threading.RLock()


def executable(name):
    ext = ".exe" if os.name == "nt" else ""
    candidate = ROOT / (name + ext)
    return str(candidate) if candidate.is_file() else shutil.which(name) or ""


@dataclass
class Job:
    id: str
    source: Path
    output: Path
    options: dict
    state: str = "receiving"
    plan: dict = field(default_factory=dict)
    lock: threading.RLock = field(default_factory=threading.RLock)
    mp4_state: str = "not_started"
    mp4_message: str = ""
    mp4_encoder: str = ""
    mp4_done: int = 0
    mp4_total: int = 0
    mp4_width: int = 0
    mp4_height: int = 0
    mp4_cancel: bool = False
    mp4_active: bool = False
    report_finished: bool = False
    tab: str = ""
    mp4_procs: list = field(default_factory=list)


def parse_mp4_plan(header):
    if not header or len(header) > 4096:
        raise ValueError("MP4 conversion metadata missing")
    try:
        packed = urlsafe_b64decode(header + "="*((-len(header))%4))
        raw = json.loads(packed.decode("utf-8"))
        if not isinstance(raw, dict):
            raise ValueError("MP4 metadata must be an object")
        result = {}
        for key, maximum in (
            ("width", 480), ("height", 240), ("count", 10000),
            ("ticks", 432000), ("sourceWidth", 3840),
            ("sourceHeight", 3840)):
            value = raw.get(key)
            if not isinstance(value, int) or isinstance(value, bool) or not 1 <= value <= maximum:
                raise ValueError("MP4 metadata field is invalid: " + key)
            result[key] = value
        if "outputWidth" in raw or "outputHeight" in raw:
            output = (raw.get("outputWidth"), raw.get("outputHeight"))
            if any(type(v) is not int for v in output) or output not in ((1080, 1920), (1080, 1440), (1920, 1080), (1440, 1080)):
                raise ValueError("Unsupported TSL output resolution")
            if result["width"] * output[1] != result["height"] * 2 * output[0]:
                raise ValueError("Requested output aspect does not match the TSL grid")
            result["outputWidth"], result["outputHeight"] = output
        fps = raw.get("fps")
        if type(fps) not in (float, int) or not math.isfinite(fps) or not 1 <= fps <= 30:
            raise ValueError("MP4 fps is invalid")
        result["fps"] = float(fps)
        if raw.get("paint") is True:
            colors = raw.get("appearance", {})
            if not isinstance(colors, dict) or any(not re.fullmatch(r"#[0-9a-fA-F]{6}", str(colors.get(k))) for k in ("foreground","background")):
                raise ValueError("Invalid paint colors")
            result.update(paint=True, appearance=colors)
        if type(raw.get("native16")) is not bool:
            raise ValueError("MP4 character font setting is invalid")
        result["native16"] = raw["native16"]
        if result["width"]*result["height"] > 480*240:
            raise ValueError("MP4 character grid exceeds supported dimensions")
        if result["sourceWidth"]*result["sourceHeight"] > 3840*2160:
            raise ValueError("MP4 source resolution exceeds 4K")
        if result["count"] > result["ticks"]:
            raise ValueError("MP4 frame timing is invalid")
        return result
    except (ValueError, TypeError, UnicodeError) as exc:
        raise ValueError("MP4 job settings are invalid: " + str(exc)) from exc


class NativeGpuClient:
    """Keep one real D3D11 device/shader alive across video frames.

    --probe rejects software DXGI adapters. The GPU endpoint never lies about
    CPU fallback: it returns 503 and lets the original JS choose C++/CPU.
    """
    def __init__(self):
        self.lock = threading.RLock()
        self.process = None
        self.name = ""
        self.reason = ""
        self.known = False
        self.healthy = False

    def probe(self):
        with self.lock:
            if self.known:
                return self.healthy
            self.known = True
            program = executable("mode4_directcompute")
            if os.name != "nt" or not program:
                self.reason = "DirectComputeはWindows用です"
                return False
            try:
                result = subprocess.run([program, "--probe"],
                    stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                    timeout=12, check=False)
                self.healthy = (result.returncode == 0 and
                    result.stdout.startswith(b"DIRECTCOMPUTE_GPU "))
                if self.healthy:
                    self.name = result.stdout.decode("utf-8", "replace").strip().split(
                        "DIRECTCOMPUTE_GPU ", 1)[-1][:120]
                else:
                    self.reason = result.stderr.decode("utf-8", "replace")[-400:]
            except (OSError, subprocess.TimeoutExpired) as exc:
                self.reason = str(exc)
            return self.healthy

    def close(self):
        with self.lock:
            proc = self.process
            self.process = None
            if proc and proc.poll() is None:
                proc.kill()
                try:
                    proc.wait(timeout=2)
                except subprocess.TimeoutExpired:
                    pass

    def compute(self, payload):
        with self.lock:
            if not self.probe():
                raise RuntimeError("DirectCompute GPU unavailable: " + self.reason)
            # The CPU/native protocol already bounds dimensions and inputs.
            if len(payload) < 36:
                raise ValueError("Incomplete GPU scorer header")
            magic, version, w, h, sample, glyphs, _, _, _ = struct.unpack_from(
                "<9I", payload)
            if magic != 0x4353344d or version != 1 or not (
                4 <= w <= 480 and 4 <= h <= 240 and
                4 <= sample <= 10 and 2 <= glyphs <= 512):
                raise ValueError("Invalid DirectCompute scorer header")
            size = w * h * glyphs * 8  # float64 scores, same as CPU wire format
            if size > 48 * 1024 * 1024:
                raise ValueError("GPU scorer output exceeds limit")
            try:
                if not self.process or self.process.poll() is not None:
                    self.process = subprocess.Popen(
                        [executable("mode4_directcompute"), "--stream"],
                        stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                        stderr=subprocess.DEVNULL, bufsize=0)
                self.process.stdin.write(payload)
                self.process.stdin.flush()
                result = bytearray()
                while len(result) < size:
                    part = self.process.stdout.read(min(1024 * 1024, size - len(result)))
                    if not part:
                        raise RuntimeError("DirectCompute process exited during GPU scoring")
                    result.extend(part)
                return bytes(result)
            except (BrokenPipeError, OSError, RuntimeError, ValueError) as exc:
                self.close()
                self.healthy = False
                self.reason = str(exc)[:400]
                raise


GPU = NativeGpuClient()
LAYOUT = ResidentFullGpuClient(executable)
CONTOUR = ContourGpuClient(executable)
MODES = ResidentModesClient(executable)
GRID120 = Grid120GpuClient(executable)
PORTABLE = PortableClient(executable)
SMALL = {cell:SmallUltimateClient(executable,cell) for cell in (30,40)}
for client in SMALL.values():atexit.register(client.close)
atexit.register(PORTABLE.close)
atexit.register(GRID120.close)
VISION = None
VISION_REASON = ""
def native_vision():
    global VISION, VISION_REASON
    if VISION is None and not VISION_REASON:
        try:
            from native_vision import NativeVision
            VISION = NativeVision(ROOT)
            VISION.initialize()
        except Exception as exc:
            VISION_REASON = str(exc)
    return VISION
atexit.register(MODES.close)
atexit.register(CONTOUR.close)
atexit.register(LAYOUT.close)
atexit.register(GPU.close)


class Handler(BaseHTTPRequestHandler):
    server_version = "TASL-FullGPU-Boost/0.3.53"
    protocol_version = "HTTP/1.1"
    disable_nagle_algorithm = True

    def allowed(self):
        origin = self.headers.get("Origin", "")
        host = self.headers.get("Host", "")
        return (host in (f"127.0.0.1:{PORT}", f"localhost:{PORT}")
                and origin in ("", f"http://127.0.0.1:{PORT}",
                               f"http://localhost:{PORT}"))

    def response(self, code, payload, kind="application/json", headers=None):
        if isinstance(payload, dict):
            payload = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        if isinstance(payload, str):
            payload = payload.encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(payload)))
        for key, value in (headers or {}).items():
            self.send_header(key, value)
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        try:
            self.wfile.write(payload)
        except (BrokenPipeError, ConnectionResetError):
            pass

    def send_file(self, filename, kind="application/octet-stream"):
        if not filename.is_file():
            return self.response(404, {"error": "File unavailable"})
        self.send_response(200)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(filename.stat().st_size))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        try:
            with filename.open("rb") as fp:
                shutil.copyfileobj(fp, self.wfile, 256 * 1024)
        except (BrokenPipeError, ConnectionResetError):
            pass

    def serve_static(self):
        if not WEB_ROOT.is_dir():
            return self.response(404, {"error": "Bundled player unavailable"})
        rel = unquote(urlsplit(self.path).path).lstrip("/") or "index.html"
        try:
            filename = (WEB_ROOT / rel).resolve()
            filename.relative_to(WEB_ROOT.resolve())
        except ValueError:
            return self.response(403, {"error": "Path denied"})
        if not filename.is_file():
            return self.response(404, {"error": "Asset not found"})
        kind = mimetypes.guess_type(filename.name)[0] or "application/octet-stream"
        if filename.suffix in (".mjs", ".js"):
            kind = "text/javascript; charset=utf-8"
        if filename.suffix == ".wasm":
            kind = "application/wasm"
        if filename.suffix == ".html":
            kind = "text/html; charset=utf-8"
        self.send_response(200)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(filename.stat().st_size))
        self.send_header("Cache-Control", "no-cache")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Content-Security-Policy",
            "default-src 'self'; script-src 'self' https://cdn.jsdelivr.net 'wasm-unsafe-eval'; "
            "worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; "
            f"img-src 'self' data:; connect-src 'self' ws://127.0.0.1:{PORT} ws://localhost:{PORT} blob: "
            "https://cdn.jsdelivr.net https://storage.googleapis.com; "
            "object-src 'none'; base-uri 'self'; frame-ancestors 'none'; media-src 'self' blob:")
        self.end_headers()
        try:
            with filename.open("rb") as fp:
                shutil.copyfileobj(fp, self.wfile, 256 * 1024)
        except (BrokenPipeError, ConnectionResetError):
            pass

    def do_GET(self):
        if not self.allowed():
            return self.response(403, {"error": "Origin denied"})
        route = urlsplit(self.path).path
        if route == "/api/instance":
            return self.response(200, {"id": self.server.instance})
        if route.startswith("/api/tab/"):
            return self.server.lifetime.connect(self, route[len("/api/tab/"):])
        if route in ("/", "/index.html"):
            self.server.lifetime.navigating()
        if re.fullmatch(r"/api/metrics/[0-9a-f]{32}/report", route):
            identity=route.split("/")[3]
            return self.send_file(DATA/("metrics-"+identity+".json"),"application/json")
        if route == "/api/vision/health":
            v = native_vision()
            return self.response(200, {"ready": bool(v and v.ready), "reason": v.reason if v else VISION_REASON,
                "backend": v.backend if v and v.ready else "CPU fallback"})
        if route == "/health/modes":
            ready=MODES.probe()
            return self.response(200,{"nativeModes":ready,"modesName":MODES.name,"modesSoftware":MODES.software,"modesReason":MODES.reason,"modesResidentVersion":2,"modesCompact":True})
        if route in ("/health/mode4/30","/health/mode4/40"):
            client=SMALL[int(route.rsplit("/",1)[1])]
            ready=client.probe()
            return self.response(200,{"ultimate":ready,"ultimateName":client.name,"software":client.software,"reason":client.reason})
        if route == "/health/mode4":
            ready=PORTABLE.probe()
            fallback=False if ready else GRID120.probe()
            return self.response(200,{"portable":ready,"portableName":PORTABLE.name,
                "grid120":fallback,"grid120Name":GRID120.name,"grid120Software":GRID120.software})
        if route == "/health/mp4":
            return self.response(200,{"nativeMp4":bool(executable("tsl_render_gpu")),"ffmpeg":bool(executable("ffmpeg")),"ffprobe":bool(executable("ffprobe"))})
        if route == "/health":
            return self.response(200, {
                "name": "TASL Native GPU PC Boost",
                "version": "0.3.53", "originalMode4": False,
                "mode4Engine": 6005, "mode4CellSize": 60, "mode4PaletteCount": 170,
                "nativeExact": bool(executable("mode4_score_exact")),
                "nativeGpu": GPU.probe(),
                "grid120": GRID120.probe(), "grid120Name": GRID120.name, "grid120Software": GRID120.software,
                "nativeModes": MODES.probe(), "modesName": MODES.name,
                "modesSoftware": MODES.software, "modesReason": MODES.reason,
                "nativeContour": CONTOUR.probe(), "contourReason": CONTOUR.reason,
                "nativeLayout": LAYOUT.probe(), "layoutName": LAYOUT.name,
                "layoutSoftware": LAYOUT.software, "layoutReason": LAYOUT.reason,
                "gpuName": GPU.name,
                "gpuReason": GPU.reason,
                "gpuEngine": "DirectCompute D3D11" if GPU.healthy else "CPU fallback",
                "nativeMp4": bool(executable("tsl_render")),
                "ffmpeg": bool(executable("ffmpeg")),
                "ffprobe": bool(executable("ffprobe"))})
        if route.startswith("/api/mp4/jobs/"):
            parts = route.strip("/").split("/")
            if len(parts) != 5 or parts[:3] != ["api", "mp4", "jobs"]:
                return self.response(404, {"error": "Unknown MP4 operation"})
            with LOCK:
                job = JOBS.get(parts[3])
            if not job:
                return self.response(404, {"error": "Unknown MP4 job"})
            if parts[4] == "status":
                with job.lock:
                    ready = job.output.with_suffix(".mp4")
                    return self.response(200, {
                        "id": job.id, "state": job.mp4_state,
                        "message": job.mp4_message, "encoder": job.mp4_encoder,
                        "done": job.mp4_done, "total": job.mp4_total,
                        "width": job.mp4_width, "height": job.mp4_height,
                        "reportFinished": job.report_finished,
                        "reportReady": job.output.with_suffix(".mp4-report.json").is_file(),
                        "size": ready.stat().st_size
                        if job.mp4_state == "done" and ready.is_file() else 0})
            if parts[4] == "report":
                return self.send_file(job.output.with_suffix(".mp4-report.json"),"application/json")
            if parts[4] == "result":
                with job.lock:
                    done = job.mp4_state == "done"
                if not done:
                    return self.response(409, {"error": "MP4 is not complete"})
                return self.send_file(job.output.with_suffix(".mp4"), "video/mp4")
        return self.serve_static()

    def do_POST(self):
        if not self.allowed():
            return self.response(403, {"error": "Origin denied"})
        route = urlsplit(self.path).path
        if route in ("/api/shift/match/cuda", "/api/shift/match/opencl"):
            from shift_match import handle
            return handle(self, route.rsplit("/", 1)[1])
        if route == "/api/metrics/start":
            return self.response(200, {"id": METRICS.start()})
        if re.fullmatch(r"/api/metrics/[0-9a-f]{32}/finish", route):
            try:
                length=int(self.headers.get("Content-Length","0"))
                if not 1<=length<=32*1024*1024: raise ValueError("Measurement report size")
                report=json.loads(self.rfile.read(length))
                if not isinstance(report,dict):raise ValueError("Measurement report object required")
                identity=route.split("/")[3];METRICS.finish(identity,report)
                return self.response(200,{"url":"/api/metrics/"+identity+"/report"})
            except Exception as e:return self.response(400,{"error":str(e)[:300]})
        if route == "/api/vision/detect":
            try:
                w, h = int(self.headers.get("X-TASL-Width", "0")), int(self.headers.get("X-TASL-Height", "0"))
                length = int(self.headers.get("Content-Length", "0"))
                if not 1 <= w <= 8192 or not 1 <= h <= 8192 or w*h > 16777216 or length != w*h*4:
                    raise ValueError("Invalid vision frame dimensions")
                payload = self.rfile.read(length)
                if len(payload) != length: raise ValueError("Incomplete vision frame")
                v = native_vision()
                if not v: raise RuntimeError(VISION_REASON)
                return self.response(200, v.detect(payload,w,h))
            except Exception as e:
                return self.response(503, {"error": str(e)[:450]})
        if route == "/api/modes/state":
            try:
                length=int(self.headers.get("Content-Length","0"))
                if not 1<=length<=256:raise ValueError("Mode snapshot request length")
                request=json.loads(self.rfile.read(length))
                return self.response(200,MODES.state(int(request["session"]),int(request["sequence"])),"application/octet-stream")
            except (ValueError,KeyError,TypeError) as e:
                return self.response(409,{"error":str(e)[:300]})
        if route in ("/api/mode4/ultimate/30","/api/mode4/ultimate/40"):
            try:
                length=int(self.headers.get("Content-Length","0"))
                if self.headers.get("Content-Type","").split(";")[0]!="application/octet-stream" or not 32<=length<=MAX_SCORE_REQUEST:
                    raise ValueError("Portable request invalid")
                payload=self.rfile.read(length)
                return self.response(200,SMALL[int(route.rsplit("/",1)[1])].compute(payload),"application/octet-stream",{"X-TASL-Compute-Backend":"Small-DirectCompute"})
            except (ValueError,OSError,RuntimeError) as e:
                return self.response(503,{"error":str(e)[:450]})
        if route == "/api/mode4/portable":
            try:
                length=int(self.headers.get("Content-Length","0"))
                if self.headers.get("Content-Type","").split(";")[0]!="application/octet-stream" or not 32<=length<=MAX_SCORE_REQUEST:
                    raise ValueError("Portable request invalid")
                payload=self.rfile.read(length)
                return self.response(200,PORTABLE.compute(payload),"application/octet-stream",{"X-TASL-Compute-Backend":"PORTABLE-DirectCompute"})
            except (ValueError,OSError,RuntimeError) as e:
                return self.response(503,{"error":str(e)[:450]})
        if route in ("/api/mode4/grid120", "/api/modes/convert", "/api/mode4/gpu-layout", "/api/mode4/gpu-contour"):
            client = GRID120 if route == "/api/mode4/grid120" else MODES if route == "/api/modes/convert" else CONTOUR if route.endswith("gpu-contour") else LAYOUT
            try:
                if self.headers.get("Content-Type", "").split(";")[0] != "application/octet-stream":
                    return self.response(415, {"error": "Binary layout payload required"})
                length = int(self.headers.get("Content-Length", "0"))
                if not 36 <= length <= MAX_SCORE_REQUEST:
                    raise ValueError("Layout request exceeds capacity")
                payload = self.rfile.read(length)
                result = client.compute(payload)
                if client is MODES and self.headers.get("X-TASL-Compact")=="1":
                    h=struct.unpack_from("<8I",result)
                    if h[2]==3:result=result[:32+h[7]*4]+result[-16:]
                return self.response(200, result, "application/octet-stream", {
                    "X-TASL-Compute-Backend": "WARP-Test" if client.software else "DirectCompute-Grid120" if client is GRID120 else "DirectCompute-Modes" if client is MODES else "DirectCompute-Global"})
            except (ValueError, OSError, RuntimeError) as e:
                return self.response(503, {"error": str(e)[:450]})
        if route == "/api/mode4/gpu-score":
            if self.headers.get("Content-Type", "").split(";")[0] != "application/octet-stream":
                return self.response(415, {"error": "GPU scorer expects a binary payload"})
            try:
                length = int(self.headers.get("Content-Length", "0"))
                if not 36 <= length <= MAX_SCORE_REQUEST:
                    raise ValueError("DirectCompute scorer payload out of range")
                payload = self.rfile.read(length)
                if len(payload) != length:
                    raise ValueError("Incomplete DirectCompute request")
                scores = GPU.compute(payload)
                return self.response(200, scores, "application/octet-stream",
                    {"X-TASL-Compute-Backend": "DirectCompute"})
            except (ValueError, OSError, RuntimeError) as exc:
                return self.response(503, {"error": str(exc)[:450]})
        if route == "/api/mode4/score":
            if self.headers.get("Content-Type", "").split(";")[0] != "application/octet-stream":
                return self.response(415, {"error": "Binary request required"})
            try:
                length = int(self.headers.get("Content-Length", "0"))
                if not 36 <= length <= MAX_SCORE_REQUEST:
                    raise ValueError("Invalid native score payload length")
                payload = self.rfile.read(length)
                if len(payload) != length:
                    raise ValueError("Incomplete score payload")
                native = executable("mode4_score_exact")
                if not native:
                    return self.response(503, {"error": "Native exact scorer missing"})
                score = subprocess.run([native], input=payload,
                                       stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                                       check=False, timeout=90)
                if score.returncode:
                    message = score.stderr.decode("utf-8", "replace")[-300:]
                    return self.response(422, {"error": message or "Exact scorer failed"})
                return self.response(200, score.stdout, "application/octet-stream")
            except (ValueError, subprocess.TimeoutExpired) as exc:
                return self.response(422, {"error": str(exc)})
        if route == "/api/mp4/jobs":
            try:
                plan = parse_mp4_plan(self.headers.get("X-TASL-Plan", ""))
                length = int(self.headers.get("Content-Length", "0"))
                if not 0 < length <= MAX_VIDEO:
                    raise ValueError("MP4 source video must be 1 byte to 2 GiB")
                jid = secrets.token_hex(12)
                source = DATA / (jid + ".source")
                with source.open("wb") as out:
                    remaining = length
                    while remaining:
                        block = self.rfile.read(min(1024 * 1024, remaining))
                        if not block:
                            raise ValueError("MP4 source transfer ended early")
                        out.write(block)
                        remaining -= len(block)
                job = Job(id=jid, source=source, output=DATA/(jid+".TSL"),
                          options={"fps": plan["fps"]}, plan=plan,
                          state="waiting_tsl", tab=self.headers.get("X-TASL-Tab", ""))
                with LOCK:
                    JOBS[jid] = job
                return self.response(202, {"id": jid})
            except (ValueError, OSError) as exc:
                if "source" in locals():
                    source.unlink(missing_ok=True)  # Our own incomplete transfer.
                return self.response(400, {"error": str(exc)})
        if route.startswith("/api/mp4/jobs/"):
            parts = route.strip("/").split("/")
            if len(parts) != 5 or parts[:3] != ["api", "mp4", "jobs"]:
                return self.response(404, {"error": "Unknown MP4 operation"})
            with LOCK:
                job = JOBS.get(parts[3])
            if not job:
                return self.response(404, {"error": "Unknown MP4 job"})
            if parts[4] == "tsl":
                with job.lock:
                    if job.state != "waiting_tsl":
                        return self.response(409, {"error": "TSL already submitted"})
                    job.state = "receiving_tsl"
                try:
                    length = int(self.headers.get("Content-Length", "0"))
                    if length <= 0:
                        raise ValueError("Empty TSL file")
                    if length > MAX_TSL:
                        raise ValueError("TSL exceeds 256 MiB (268435456 bytes)")
                    temporary = job.output.with_suffix(".upload")
                    with temporary.open("wb") as out:
                        remaining = length
                        while remaining:
                            block = self.rfile.read(min(1024 * 1024, remaining))
                            if not block:
                                raise ValueError("TSL upload ended early")
                            out.write(block)
                            remaining -= len(block)
                    with temporary.open("rb") as check:
                        head = check.read(1024)
                        expected = ("1.08\r\n" + str(job.plan["count"]) + "\r\n" +
                                    str(job.plan["width"]) + "\r\n" +
                                    str(job.plan["height"]) + "\r\n").encode("ascii")
                        if not head.startswith(expected):
                            raise ValueError("TSL header does not match original plan")
                        if job.plan["native16"] and b"# PC98_FONT_16X16" not in head:
                            raise ValueError("Original PC-98 font flag missing")
                        check.seek(-1, os.SEEK_END)
                        if check.read(1) != b"\x1a":
                            raise ValueError("Original TSL file is incomplete")
                    with job.lock:
                        if job.mp4_cancel:
                            raise ValueError("TSL transfer cancelled")
                        temporary.replace(job.output)
                        job.state = "done"
                    return self.response(200, {"state": "done"})
                except (ValueError, OSError) as exc:
                    job.output.with_suffix(".upload").unlink(missing_ok=True)
                    with job.lock:
                        job.state = "cancelled" if job.mp4_cancel else "waiting_tsl"
                    return self.response(422, {"error": str(exc)})
            if parts[4] == "start":
                with job.lock:
                    if job.state != "done" or not job.output.is_file():
                        return self.response(409, {"error": "Original TSL not yet saved"})
                    if job.mp4_active:
                        return self.response(202, {"state": job.mp4_state})
                    if job.mp4_state == "done" and job.output.with_suffix(".mp4").is_file():
                        return self.response(200, {"state": "done"})
                    if job.mp4_cancel:
                        return self.response(409, {"error": "MP4 job cancelled"})
                    job.mp4_active = True
                    job.report_finished = False
                    job.mp4_state = "queued"
                threading.Thread(target=mp4_native.run_mp4,
                                 args=(job, executable), daemon=True).start()
                return self.response(202, {"state": "queued"})
            if parts[4] == "cancel":
                with job.lock:
                    job.mp4_cancel = True
                    if job.mp4_state == "not_started":
                        job.mp4_state = "cancelled"
                        mp4_native.discard_job_source(job)
                    for proc in job.mp4_procs:
                        if proc.poll() is None:
                            proc.terminate()
                return self.response(200, {"ok": True})
        return self.response(404, {"error": "Unknown operation"})

    def log_message(self, fmt, *args):
        print("TASL faithful:", fmt % args, flush=True)


def cancel_exports(tab):
    with LOCK:
        jobs = list(JOBS.values())
    for job in jobs:
        if tab is not None and job.tab != tab:
            continue
        with job.lock:
            job.mp4_cancel = True
            for proc in job.mp4_procs:
                try:
                    if proc.poll() is None:
                        proc.terminate()
                except OSError:
                    pass


def main():
    ThreadingHTTPServer.allow_reuse_address = False
    try:
        server = ThreadingHTTPServer((HOST, PORT), Handler)
    except OSError as exc:
        raise SystemExit("Port 39083 in use. Close the other TASL PC Boost first.") from exc
    url = f"http://{HOST}:{PORT}/"
    print("TASL Native GPU PC Boost: " + url, flush=True)
    if os.getenv("TASL_NO_BROWSER") != "1" and WEB_ROOT.joinpath("index.html").exists():
        webbrowser.open(url)  # Launch outside the conversion job.
    parents = [os.getppid()] if getattr(sys, "frozen", False) else []
    try:
        server.instance = secrets.token_hex(16)
        Lifetime(server, parents, cancel_exports).serve()
    except KeyboardInterrupt:
        print("Stopped.")
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
