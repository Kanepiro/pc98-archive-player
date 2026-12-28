"""Build the standard home.20 Mode 5 atlas-render and FFmpeg commands."""
from pathlib import Path


def paint_command(job, executable, fps, width, height, encoder_opts, target):
    root = Path(__file__).resolve().parents[1]
    renderer = [str(root / "runtime" / "python.exe"), "-B", str(Path(__file__).with_name("paint_render.py")),
                "--input", str(job.output), "--fps", str(fps)]
    colors = job.plan["appearance"]
    expressions = []
    for index, channel in enumerate("rgb"):
        section = slice(1 + 2 * index, 3 + 2 * index)
        fg, bg = (int(colors[key][section], 16) for key in ("foreground", "background"))
        expressions.append(f"{channel}='{bg}+({fg}-{bg})*val/255'")
    cmd = [executable("ffmpeg"), "-nostdin", "-hide_banner", "-loglevel", "error",
           "-f", "rawvideo", "-pixel_format", "gray", "-video_size", f"{width}x{height}",
           "-framerate", str(fps), "-i", "pipe:0", "-i", str(job.source), "-map", "0:v:0",
           "-map", "1:a:0?", "-vf", "format=gbrp,lutrgb=" + ":".join(expressions),
           *encoder_opts, "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart",
           "-stats_period", "0.5", "-progress", "pipe:2", "-y", str(target)]
    return cmd, renderer
