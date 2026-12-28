"""Build the Windows distribution from the verified public v0.3.49 source and runtime."""
import argparse
import hashlib
import json
from pathlib import Path, PurePosixPath
import shutil
import subprocess
import zipfile

root = Path(__file__).resolve().parents[1]
patches = root / "scripts/windows"
parser = argparse.ArgumentParser()
parser.add_argument("--source-zip", type=Path, required=True)
parser.add_argument("--runtime-zip", type=Path, required=True)
parser.add_argument("--toolchain", type=Path, required=True, help="llvm-mingw-20241015-ucrt-x86_64")
parser.add_argument("--out", type=Path, required=True, help="New directory inside this checkout")
parser.add_argument("--patch", default="patch", help="GNU patch executable")
parser.add_argument("--official", action="store_true", help="Label the verified public package as an official release")
args = parser.parse_args()

def sha(file):
    with file.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()

for file, expected in [(args.source_zip, "d07bbb89eb77f7c76e765cbaaf428c3428acb9157a66365246741589fb5e3dc2"),
                       (args.runtime_zip, "f89a2501c6d51edd6e65d57882f48b7f2049cb195e289e18c4a2972d9716ac9f")]:
    if sha(file) != expected:
        raise ValueError(f"Incorrect public v0.3.49 archive: {file.name}")
out = args.out.resolve()
if root not in out.parents:
    raise ValueError("Build output must be inside the checkout")
out.mkdir(parents=True, exist_ok=False)
stage, release = out / "windows", out / "TASL-PC-Boost"
with zipfile.ZipFile(args.source_zip) as source:
    for item in source.infolist():
        if item.filename.startswith("windows/"):
            source.extract(item, out)
subprocess.run([args.patch, "--batch", "--forward", "-p1", "-i", str(patches / "v0.3.49.patch")], cwd=stage, check=True)
subprocess.run([args.patch, "--batch", "--forward", "-p1", "-i", str(patches / "v0.3.51.patch")], cwd=stage, check=True)
subprocess.run([args.patch, "--batch", "--forward", "-p1", "-i", str(patches / "v0.3.52.patch")], cwd=stage, check=True)
subprocess.run([args.patch, "--batch", "--forward", "-p1", "-i", str(patches / "v0.3.53.patch")], cwd=stage, check=True)
subprocess.run([args.patch, "--batch", "--forward", "-p1", "-i", str(patches / "v0.3.53-ui.patch")], cwd=stage, check=True)
# Both clients use the same workspace. Retain the native shell and its boost control.
native_index = stage / "public/index.html"
native_html = native_index.read_text("utf-8")
web_html = (root / "public/index.html").read_text("utf-8")
start, end = '<nav class="tabs"', '<footer>'
boost_control = next(line for line in native_html.splitlines() if 'id="pc-boost-setting"' in line)
workspace = web_html[web_html.index(start):web_html.index(end)].replace("<!-- windows-boost-control -->", boost_control)
native_html = native_html[:native_html.index(start)] + workspace + native_html[native_html.index(end):]
native_index.write_text(native_html.replace("</head>", '<link rel="stylesheet" href="/workspace-ui.css"></head>'), encoding="utf-8")
shutil.copyfile(patches / "shift-native-gpu.js", stage / "public/shift-native-gpu.js")
shutil.copyfile(patches / "shift_match.py", stage / "native-boost/shift_match.py")
shutil.copytree(patches / "shift-kernels", stage / "native-boost/shift-kernels")
shutil.copyfile(patches / "lifetime.py", stage / "native-boost/lifetime.py")
shutil.copyfile(patches / "native-tab.js", stage / "public/native-tab.js")
for name in json.loads((patches / "common.json").read_text("utf-8")):
    shutil.copyfile(root / name, stage / name)
for file in (root / "public").glob("paint-*"):
    shutil.copyfile(file, stage / "public" / file.name)
shutil.copyfile(patches / "paint-render-spec.json", stage / "public/paint-render-spec.json")
for file in patches.glob("paint_*.py"):
    shutil.copyfile(file, stage / "native-boost" / file.name)
# Node resolves build tools from this checkout. The existing release build also
# opens three dependency license paths relative to its working directory.
for name in ("mediabunny/LICENSE", "@mediabunny/aac-encoder/LICENSE", "@mediabunny/aac-encoder/licenses/ffmpeg"):
    dest = stage / "node_modules" / name
    dest.parent.mkdir(parents=True, exist_ok=True)
    src = root / "node_modules" / name
    if src.is_dir():
        shutil.copytree(src, dest)
    else:
        shutil.copyfile(src, dest)
subprocess.run(["node", "scripts/build.mjs"], cwd=stage, check=True)

with zipfile.ZipFile(args.runtime_zip) as runtime:
    for item in runtime.infolist():
        parts = PurePosixPath(item.filename).parts
        if len(parts) < 2 or parts[1] in ("app", "python-source", "SHA256SUMS.json", "TASL-PC-Boost.exe"):
            continue
        runtime.extract(item, out)
shutil.copytree(stage / "dist", release / "app")
(release / "python-source").mkdir()
for file in (stage / "native-boost").glob("*.py"):
    shutil.copyfile(file, release / "python-source" / file.name)
shutil.copytree(stage / "native-boost/shift-kernels", release / "python-source/shift-kernels")
tool = args.toolchain.resolve() / "bin"
resource = out / "public-version.o"
subprocess.run([tool / "llvm-windres.exe", "public-version.rc", resource], cwd=stage / "native-boost", check=True)
subprocess.run([tool / "clang++.exe", "-std=c++17", "-O3", "-march=x86-64", "-mtune=generic", "-mno-avx",
                "-ffp-contract=off", "-static", "-municode", "-mwindows", "grid120_launcher.cpp", resource,
                "-o", release / "TASL-PC-Boost.exe"], cwd=stage / "native-boost", check=True)
version = json.loads((stage / "package.json").read_text("utf-8"))["version"]
for name in ["README-RELEASE.txt", "はじめにお読みください.txt"]:
    file = release / name
    file.write_bytes(file.read_bytes().replace(b"0.3.49", version.encode()).replace(
        b"Official public Boost release.", b"Official public Boost release." if args.official else b"Local build for review."))
guide = (patches / "はじめにお読みください.txt").read_bytes()
(release / "はじめにお読みください.txt").write_bytes(guide.replace(guide.splitlines()[0], b"v" + version.encode(), 1))
metadata = {"version": version, "runtimeVersion": "0.3.49", "runtimeSHA256": sha(args.runtime_zip),
            "sourceSHA256": sha(args.source_zip), "compiler": subprocess.check_output([tool / "clang++.exe", "--version"]).decode().splitlines()[0]}
(release / "RELEASE-BUILD.json").write_text(json.dumps(metadata, indent=2), encoding="utf-8")
manifest = {f.relative_to(release).as_posix(): sha(f) for f in sorted(release.rglob("*")) if f.is_file()}
(release / "SHA256SUMS.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")
archive = out / f"TASL-PC-Boost-v{version}-Windows-x64.zip"
with zipfile.ZipFile(archive, "x", zipfile.ZIP_DEFLATED, compresslevel=6) as packed:
    for f in sorted(release.rglob("*")):
        if f.is_file():
            packed.write(f, f.relative_to(out))
with zipfile.ZipFile(archive) as packed:
    if packed.testzip():
        raise ValueError("Windows ZIP integrity check failed")
print(archive.name, sha(archive))
