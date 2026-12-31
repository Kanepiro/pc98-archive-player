"""Preserve presentation windows independently from compressed frame sizes."""
import json
import struct
import subprocess
from pathlib import Path


def number(b, p, width=4, signed=False):
    if p < 0 or p + width > len(b):
        raise ValueError("MP4 header is truncated")
    return int.from_bytes(b[p:p+width], "big", signed=signed)


def atoms(b):
    p = 8
    while p < len(b):
        length = number(b, p)
        if length < 8 or p + length > len(b):
            raise ValueError("Invalid MP4 box")
        yield b[p:p+length]
        p += length


def get(b, kind, default=None):
    return next((x for x in atoms(b) if x[4:8] == kind), default)


def moov(path):
    with open(path, "rb") as f:
        size = f.seek(0, 2)
        f.seek(0)
        while f.tell()+8 <= size:
            p = f.tell()
            n, tag = struct.unpack(">I4s", f.read(8))
            if p == 0 and tag not in (b"ftyp", b"moov", b"free", b"mdat", b"wide", b"skip"):
                return None
            if n == 1:
                n = struct.unpack(">Q", f.read(8))[0]
            elif n == 0:
                n = size-p
            if n < 8 or p+n > size:
                raise ValueError("Invalid MP4 length")
            if tag == b"moov":
                if n > 67108864:
                    raise ValueError("MP4 metadata too large")
                f.seek(p)
                return p, f.read(n)
            f.seek(p+n)
    return None


def header(box):
    i = 28 if box[8] else 20
    return number(box, i), number(box, i+4, 8 if box[8] else 4)


def tracks(b):
    scale, _ = header(get(b, b"mvhd"))
    result = {}
    for t in atoms(b):
        if t[4:8] != b"trak":
            continue
        m = get(t, b"mdia")
        kind = get(m, b"hdlr")[16:20]
        if kind not in (b"vide", b"soun") or kind in result:
            continue
        hz, length = header(get(m, b"mdhd"))
        tab = get(get(m, b"minf"), b"stbl")
        st = get(tab, b"stts")
        count = number(st, 12)
        if not count:  # fragmented files use ffprobe packet timing
            continue
        ticks = sum(number(st, p)*number(st, p+4) for p in range(16, 16+8*count, 8))
        box = get(get(t, b"edts", b"12345678"), b"elst")
        start = media = 0
        duration = (length or ticks)/hz
        if box:
            w = 8 if box[8] else 4
            seen = False
            for i in range(number(box, 12)):
                pos = 16+i*(2*w+4)
                span = number(box, pos, w)/scale
                at = number(box, pos+w, w, True)
                if seen or number(box, pos+2*w) != 65536:
                    raise ValueError("複数区間または変速編集されたMP4です。TSLは保存できます。")
                if at == -1:
                    start += span
                else:
                    duration, media, seen = span or duration-at/hz, at, True
        result[kind] = dict(start=start, end=start+duration, media=media, hz=hz, ticks=ticks)
    return result


def probe(path, ffprobe):
    data = json.loads(subprocess.check_output(
        [ffprobe, "-v", "error", "-show_entries", "stream=codec_type,sample_rate,start_time,duration",
         "-of", "json", str(path)], creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0)))
    streams = data["streams"]
    audio = next((x for x in streams if x["codec_type"] == "audio"), None)
    if not audio:
        return None
    raw = moov(path)
    windows = tracks(raw[1]) if raw else {}
    base = min((float(x.get("start_time", 0)) for x in streams if x["codec_type"] in ("audio", "video")), default=0)
    for x in streams:
        k = {"audio": b"soun", "video": b"vide"}.get(x["codec_type"])
        if k and k not in windows:
            start = max(0, float(x.get("start_time", base))-base)
            windows[k] = dict(start=start, end=start+float(x["duration"]) if "duration" in x else None)
    windows["rate"] = int(audio["sample_rate"])
    return windows


def configure(cmd, expected):
    if not expected:
        return
    a = expected[b"soun"]
    filters = []
    if a["end"] is not None:
        samples = round((a["end"]-a["start"])*expected["rate"])
        if samples <= 0:
            raise ValueError("音声の再生範囲が空です")
        filters.append("atrim=end_sample=%d" % samples)
    # FFmpeg has applied the demuxer's edit/skip samples. Encode relative
    # to zero so the muxer records the encoder's own leading delay.
    filters.append("asetpts=N/SR/TB")
    scale = "100000" if max(expected[k]["end"] or 0 for k in (b"vide", b"soun")) > 4200 else "1000000"
    cmd[-1:-1] = ["-af", ",".join(filters), "-movie_timescale", scale, "-use_editlist", "1"]


def pack(tag, data):
    return struct.pack(">I4s", len(data)+8, tag)+data


def put(box, offset, value, width=4):
    return box[:offset]+value.to_bytes(width, "big")+box[offset+width:]


def patch_track(t, want, current, scale):
    start = round(want["start"]*scale)
    end = round((want["end"] if want["end"] is not None else
                 want["start"]+current["end"]-current["start"])*scale)
    # Keep the encoder-generated media offset, including AVC composition delay.
    lead = current["media"]
    entries = struct.pack(">IiI", start, -1, 65536) if start else b""
    entries += struct.pack(">IiI", end-start, lead, 65536)
    edits = pack(b"edts", pack(b"elst", struct.pack(">II", 0, len(entries)//12)+entries))
    boxes = []
    for x in atoms(t):
        if x[4:8] == b"tkhd":
            boxes.append(put(x, 36 if x[8] else 28, end, 8 if x[8] else 4))
            boxes.append(edits)
        elif x[4:8] != b"edts":
            boxes.append(x)
    return pack(b"trak", b"".join(boxes)), end


def relocate(b, threshold, delta):
    kind = b[4:8]
    if kind in (b"moov", b"trak", b"mdia", b"minf", b"stbl"):
        return pack(kind, b"".join(relocate(x, threshold, delta) for x in atoms(b)))
    if kind in (b"stco", b"co64"):
        w = 4 if kind == b"stco" else 8
        out = bytearray(b)
        for p in range(16, 16+number(b, 12)*w, w):
            offset = number(b, p, w)
            if offset >= threshold:
                out[p:p+w] = (offset+delta).to_bytes(w, "big")
        return bytes(out)
    return b


def finish(path, expected):
    if not expected:
        validate(path, expected)
        return
    pos, b = moov(path)
    scale, _ = header(get(b, b"mvhd"))
    actual = tracks(b)
    result = list(atoms(b))
    maximum = 0
    for i, x in enumerate(result):
        if x[4:8] == b"trak":
            k = get(get(x, b"mdia"), b"hdlr")[16:20]
            if k in expected:
                result[i], end = patch_track(x, expected[k], actual[k], scale)
                maximum = max(maximum, end)
    for i, x in enumerate(result):
        if x[4:8] == b"mvhd":
            result[i] = put(x, 32 if x[8] else 24, maximum, 8 if x[8] else 4)
    updated = pack(b"moov", b"".join(result))
    delta = len(updated)-len(b)
    if delta:
        updated = relocate(updated, pos+len(b), delta)
    # The fast-start movie precedes the media. Move in bounded blocks if
    # inserting a leading empty edit changed its size.
    with open(path, "r+b") as f:
        if delta:
            src, end = pos+len(b), f.seek(0, 2)
            size = end-src
            while size:
                n = min(size, 1048576)
                p = src+size-n if delta > 0 else end-size
                f.seek(p)
                block = f.read(n)
                if len(block) != n:
                    raise IOError("MP4の移動に失敗しました")
                f.seek(p+delta)
                f.write(block)
                size -= n
            f.truncate(end+delta)
        f.seek(pos)
        f.write(updated)
    validate(path, expected)


def validate(path, expected):
    actual = tracks(moov(path)[1])
    if b"vide" not in actual or (b"soun" in actual) != bool(expected):
        raise ValueError("MP4のトラックが一致しません")
    if not expected:
        return
    for v in ("start", "end"):
        if all(expected[k][v] is not None for k in (b"soun", b"vide")):
            drift = [actual[k][v]-expected[k][v] for k in (b"soun", b"vide")]
            if abs(drift[0]-drift[1]) > .002:
                raise ValueError("MP4の音声と映像の位置が一致しません")
    for k in (b"soun", b"vide"):
        a, e = actual[k], expected[k]
        if any(e[v] is not None and abs(a[v]-e[v]) > .002 for v in ("start", "end")):
            raise ValueError("MP4の再生区間が元動画と一致しません。TSLは保存できます。")
        if k == b"soun" and (a["media"] < 0 or
                a["media"]+round((a["end"]-a["start"])*a["hz"]) > a["ticks"]+1):
            raise ValueError("MP4の有効音声が不足しています")

