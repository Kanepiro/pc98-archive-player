"""Exercise the Windows package's exporter with real TSL, audio and local codecs."""
import argparse
import hashlib
import json
import importlib.util
import math
from pathlib import Path
import shutil
import subprocess
import sys
import threading
from types import SimpleNamespace

parser = argparse.ArgumentParser()
for name in ("package", "clip", "frames", "out"):
    parser.add_argument("--"+name, type=Path, required=True)
parser.add_argument("--home-native", type=Path, required=True, help="Read-only home.20 native-boost directory")
parser.add_argument("--cells", type=int, nargs="+", default=[20,30,40,60])
args = parser.parse_args()
package=args.package.resolve()
sys.path.insert(0,str(package / "python-source"))
import mp4_native

sys.path.insert(0, str(args.home_native.resolve()))
spec = importlib.util.spec_from_file_location("reference_encoder", args.home_native / "mp4_native.py")
home = importlib.util.module_from_spec(spec)
spec.loader.exec_module(home)

def executable(name):
    path=package/(name+".exe")
    return str(path) if path.is_file() else None

def streams(path):
    return json.loads(subprocess.check_output([executable("ffprobe"),"-v","error",
        "-show_entries","stream=codec_name,width,height,nb_frames,start_time,duration,channels,sample_rate","-of","json",path]))["streams"]

def pcm(path):
    return hashlib.sha256(subprocess.check_output([executable("ffmpeg"),"-v","error","-i",path,"-map","0:a:0","-f","s16le","-"])).hexdigest()

args.out.mkdir(parents=True,exist_ok=False)
results=[]
for cell in args.cells:
    source_tsl=args.frames/f"paint-{cell}.TSL"
    header=source_tsl.read_bytes().split(b"\x0c",1)[0].splitlines()
    timing=next(s.split() for s in header if s.startswith(b"# TASL_MODE4_TIMING "))
    fps,end=map(float,timing[2:])
    for path_id in ("home-cpu","automatic","cpu"):
        output=args.out/f"paint-{cell}-{path_id}.TSL"
        shutil.copyfile(source_tsl,output)
        count=int(header[1])
        plan=dict(paint=True,sourceWidth=320,sourceHeight=180,fps=fps,count=count,ticks=round(end*60),
                  appearance={"foreground":"#e3f4e8","background":"#080d12"})
        job=SimpleNamespace(source=args.clip.resolve(),output=output.resolve(),lock=threading.Lock(),plan=plan,options={"fps":fps},
                            mp4_cancel=False,id="paint-export-test")
        target=output.with_suffix(".mp4")
        if path_id=="automatic":
            mp4_native.run_mp4(job,executable)
            assert job.mp4_state=="done",job.mp4_message
        else:
            w,h=mp4_native.metadata(output)
            job.mp4_total=count
            job.shift_grid = True
            encoder = home if path_id == "home-cpu" else mp4_native
            ok,reason=encoder._encode(job,executable,fps,w,h,w,h,False,target)
            assert ok,reason
        tracks=streams(target)
        assert int(tracks[0]["nb_frames"])==count and abs(float(tracks[0]["duration"])-math.ceil(end*fps)/fps)<=1/60000
        assert (tracks[0]["width"],tracks[0]["height"])==mp4_native.metadata(output)
        if path_id == "home-cpu":
            gold_audio, gold_streams = pcm(target), tracks
            gold_video = hashlib.sha256(subprocess.check_output([executable("ffmpeg"), "-v", "error", "-i", target,
                "-map", "0:v:0", "-threads", "1", "-pix_fmt", "rgb24", "-f", "rawvideo", "-"])).hexdigest()
        else:
            assert pcm(target) == gold_audio and tracks == gold_streams
            if job.mp4_encoder == "libx264 (CPU)":
                rgb = subprocess.check_output([executable("ffmpeg"), "-v", "error", "-i", target, "-map", "0:v:0",
                    "-threads", "1", "-pix_fmt", "rgb24", "-f", "rawvideo", "-"])
                assert hashlib.sha256(rgb).hexdigest() == gold_video
        subprocess.run([executable("ffmpeg"),"-v","error","-xerror","-i",target,"-f","null","-"],check=True)
        results.append(dict(cell=cell,route=path_id,encoder=job.mp4_encoder,tracks=tracks,
                            audioPCM=pcm(target),sha256=hashlib.sha256(target.read_bytes()).hexdigest()))
        (args.out/"results.json").write_text(json.dumps(results,indent=2),encoding="utf-8")
        print(cell,path_id,job.mp4_encoder,flush=True)
