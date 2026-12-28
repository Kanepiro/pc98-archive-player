"""Stream native-size paint coverage from the same OTF masks as Canvas."""
import argparse
import base64
import hashlib
import json
import math
from pathlib import Path
import sys

PUBLIC = Path(__file__).resolve().parents[1] / "app"


def grid_metadata(line, columns, rows):
    _, _, version, cell, w, h = line.split()
    version, cell, w, h = map(int, (version, cell, w, h))
    if (version != 2 or cell not in (20,30,40,60,80,100,120)
            or min(w,h) < 1 or w*h > 3840*2160
            or (math.ceil(w/cell), math.ceil(h/cell)) != (columns,rows)):
        raise ValueError("Invalid paint viewport")
    return cell, w, h


def render(source, output, fps, sequence):
    spec = json.loads((PUBLIC / "paint-render-spec.json").read_text("utf-8"))
    with source.open("rb") as stream, source.open("rb") as positions:
        if stream.readline().strip() != b"1.08":
            raise ValueError("TSL version")
        count, width, rows = (int(stream.readline()) for _ in range(3))
        cols = width//2
        if width%2 or not 0<count<=10000 or not 0<cols<=256 or not 0<rows<=256:
            raise ValueError("Invalid TSL dimensions")
        offsets = {}
        while True:
            at = stream.tell()
            line = stream.readline()
            if not line: raise ValueError("Truncated header")
            if line.startswith(b"\x0c"): break
            if line.startswith(b"# TASL_SHIFT_GRID "):
                cell,w,h = grid_metadata(line, cols, rows)
            if line.startswith(b"# TASL_MODE4_TIMING "):
                source_fps, duration = map(float, line.split()[2:])
            if line.startswith(b"# TASL_MODE4_OFFSETS "):
                _,_,index,_ = line.split()
                index = int(index)
                if index in offsets or not 0<=index<count: raise ValueError("Invalid offset frame")
                offsets[index] = at
        if offsets and len(offsets)!=count: raise ValueError("Missing offsets")
        while True:
            line = stream.readline()
            if not line: raise ValueError("Missing schedule")
            if line.startswith(b"\x0c"): break
        profile = spec["profiles"][str(cell)]
        masks = (PUBLIC / f"shift-atlas{cell}.bin").read_bytes()
        if hashlib.sha256(masks).hexdigest()!=profile["hash"]: raise ValueError("Atlas mismatch")
        glyphs = {}
        for i,box in enumerate(profile["bounds"]):
            l,t,r,b = box
            glyphs[spec["chars"][i]] = (box, [masks[(i*cell+y)*cell+l:(i*cell+y)*cell+r] for y in range(t,b)])
        ox,oy = (cols*cell-w)//2,(rows*cell-h)//2
        n = 0
        for index in range(count):
            gray=bytearray(w*h)
            if offsets:
                positions.seek(offsets[index])
                pos=base64.b64decode(positions.readline().split()[3],validate=True)
                if len(pos)!=width*rows: raise ValueError("Invalid offset length")
            else: pos=bytes([60])*(width*rows)
            for y in range(rows):
                line=stream.readline().rstrip(b"\r\n").decode("cp932")
                if len(line)!=cols: raise ValueError("Invalid row")
                for x,char in enumerate(line):
                    i=(cols*y+x)*2
                    dx,dy=pos[i]-60,pos[i+1]-60
                    if char=="　":
                        if dx or dy: raise ValueError("Moved space")
                        continue
                    box,ink=glyphs[char]
                    l,t,r,b=box
                    if (max(abs(dx),abs(dy))>60 or dx%profile["step"] or dy%profile["step"]
                            or l+dx<0 or r+dx>cell or t+dy<0 or b+dy>cell):
                        raise ValueError("Invalid glyph placement")
                    left=x*cell+dx-ox+l
                    top=y*cell+dy-oy+t
                    start,end=max(0,-left),min(r-l,w-left)
                    if end<=start: continue
                    for row in range(max(0,-top),min(b-t,h-top)):
                        at=(top+row)*w+left
                        gray[at+start:at+end]=ink[row][start:end]
            if stream.readline().rstrip(b"\r\n")!=b"\x0c": raise ValueError("Missing frame separator")
            if sequence: output.write(gray)
            else:
                while n<math.ceil(duration*fps) and min(count-1,int(n*source_fps/fps))==index:
                    output.write(gray)
                    n+=1


if __name__=="__main__":
    args=argparse.ArgumentParser()
    args.add_argument("--input",type=Path,required=True)
    args.add_argument("--fps",type=float,required=True)
    args.add_argument("--sequence",type=int,default=0)
    opts=args.parse_args()
    render(opts.input,sys.stdout.buffer,opts.fps,opts.sequence)

