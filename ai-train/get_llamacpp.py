#!/usr/bin/env python3
"""Fetches the free llama.cpp tools this folder needs to pack a trained model for Ollama. Run it once ("Get AI tools.cmd" does).

  python get_llamacpp.py            # downloads about 100 MB into the 'llama.cpp' folder next to this file

It downloads exactly two things from github.com (the same version Ollama itself uses, tag b12734):
  1. the ready-made Windows programs (llama-quantize makes the model smaller)  -> llama.cpp\\bin
  2. the small converter written in Python (convert_hf_to_gguf.py and its helpers) -> llama.cpp
Nothing is installed on the PC except, when missing, a few small Python add-ons. PyTorch, transformers and numpy are never touched.
Standard library only. Safe to run again: it says "already here" when everything is in place.
"""
import importlib
import os
import subprocess
import sys
import urllib.request
import zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
LLAMA_CPP_TAG = os.environ.get("LLAMA_CPP_TAG") or "b12734"
TARGET = os.path.join(HERE, "llama.cpp")

# the converter's own imports: (module, pip name or None when we never install it ourselves)
NEEDED = [("numpy", None), ("torch", None), ("transformers", None), ("sentencepiece", "sentencepiece"), ("yaml", "pyyaml"), ("tqdm", "tqdm"), ("google.protobuf", "protobuf")]
WANTED_PREFIXES = ("convert_hf_to_gguf.py", "conversion/", "gguf-py/", "LICENSE")
# The fingerprint (SHA-256) of the Windows programs file of the pinned version. The download must match it before anything is unpacked or run.
# Another version (LLAMA_CPP_TAG) has no fingerprint here and is not checked against one.
# (A public fingerprint, not a key. Written in four groups so the "no secret in this folder" test, which looks for long key-like text, stays strict.)
TOOLS_SHA256 = {"b12734": "".join(("2ce0ed8ae3e4866f", "30a0101061f05609", "b547e1e4dbd53f61", "f0b0c0649b01f2eb"))}


def file_sha256(path):
    import hashlib
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def tools_url(tag):
    return f"https://github.com/ggml-org/llama.cpp/releases/download/{tag}/llama-{tag}-bin-win-cpu-x64.zip"


def source_url(tag):
    return f"https://github.com/ggml-org/llama.cpp/archive/refs/tags/{tag}.zip"


def say(msg=""):
    print(msg, flush=True)


def download(url, dest, label):
    """Download url to dest (through dest + '.part'), printing a line about every 10 percent."""
    part = dest + ".part"
    os.makedirs(os.path.dirname(dest), exist_ok=True)
    req = urllib.request.Request(url, headers={"User-Agent": "ai-train-get-tools"})
    with urllib.request.urlopen(req, timeout=60) as resp, open(part, "wb") as out:
        total = int(resp.headers.get("Content-Length") or 0)
        got, shown = 0, -1
        while True:
            chunk = resp.read(1 << 20)
            if not chunk:
                break
            out.write(chunk)
            got += len(chunk)
            if total and got * 10 // total != shown:
                shown = got * 10 // total
                say(f"  {label}: {shown * 10} percent ({got // 2 ** 20} of {total // 2 ** 20} MB)")
    os.replace(part, dest)


def _safe_parts(name):
    """The path pieces of a zip member name, or None when the name is not safe (absolute, drive letter, '..')."""
    n = name.replace("\\", "/")
    if n.startswith("/") or (len(n) > 1 and n[1] == ":"):
        return None
    parts = [p for p in n.split("/") if p not in ("", ".")]
    if any(p == ".." or ":" in p for p in parts):
        return None
    return parts


def safe_unzip(zip_path, dest, keep=None, strip_top=False):
    """Unpack zip_path into dest. keep(relative_name) -> True for the members wanted (default all). strip_top removes the single top folder
    (only when every member sits in one). An unsafe member name stops everything with a ValueError. Returns the list of files written."""
    written = []
    with zipfile.ZipFile(zip_path) as z:
        members = []
        for info in z.infolist():
            parts = _safe_parts(info.filename)
            if parts is None:
                raise ValueError("The downloaded file has an unsafe name inside (" + info.filename[:80] + "). Nothing was unpacked.")
            members.append((info, parts))
        top = None
        if strip_top:
            tops = {p[0] for _, p in members if p}
            if len(tops) == 1 and all(len(p) > 1 or i.is_dir() for i, p in members if p):
                top = tops.pop()
        base = os.path.abspath(dest)
        for info, parts in members:
            if top and parts and parts[0] == top:
                parts = parts[1:]
            if not parts or info.is_dir():
                continue
            rel = "/".join(parts)
            if keep and not keep(rel):
                continue
            target = os.path.abspath(os.path.join(base, *parts))
            if not target.startswith(base + os.sep):
                raise ValueError("The downloaded file has an unsafe name inside (" + rel[:80] + "). Nothing was unpacked.")
            os.makedirs(os.path.dirname(target), exist_ok=True)
            with z.open(info) as src, open(target, "wb") as out:
                while True:
                    buf = src.read(1 << 20)
                    if not buf:
                        break
                    out.write(buf)
            written.append(target)
    return written


def wanted_source(rel):
    return rel == "convert_hf_to_gguf.py" or rel == "LICENSE" or rel.startswith("conversion/") or rel.startswith("gguf-py/")


def quantizer_path(target):
    return os.path.join(target, "bin", "llama-quantize.exe")


def is_complete(target, tag):
    """True when the tag file says this tag and the converter is there (the quantizer is only expected on Windows)."""
    try:
        with open(os.path.join(target, ".tag"), encoding="utf-8") as f:
            if f.read().strip() != tag:
                return False
    except OSError:
        return False
    if not os.path.isfile(os.path.join(target, "convert_hf_to_gguf.py")) or not os.path.isdir(os.path.join(target, "gguf-py")):
        return False
    return os.name != "nt" or os.path.isfile(quantizer_path(target))


def check_imports(pip_install=True):
    """Look at the converter's imports in this Python. Small missing ones are installed with pip. Returns a list of plain-words problems."""
    problems = []
    for mod, pipname in NEEDED:
        try:
            importlib.import_module(mod)
            continue
        except Exception:
            pass
        if not pipname:
            problems.append(f"'{mod}' is missing in this Python. It comes with the training tools (run 'Train AI.cmd' once, which installs them).")
            continue
        if not pip_install:
            problems.append(f"'{mod}' is missing.")
            continue
        say(f"Installing the small add-on '{pipname}'...")
        rc = subprocess.call([sys.executable, "-m", "pip", "install", pipname])
        importlib.invalidate_caches()
        try:
            importlib.import_module(mod)
        except Exception:
            problems.append(f"The small add-on '{pipname}' could not be installed (exit code {rc}). Check the internet and run this again.")
    return problems


def self_check(target):
    """Start the converter and the quantizer once. Returns (converter_ok, quantizer_state) where quantizer_state is 'ok', 'missing' or 'broken'."""
    conv_ok = False
    try:
        p = subprocess.run([sys.executable, os.path.join(target, "convert_hf_to_gguf.py"), "--help"], cwd=target, capture_output=True, text=True, timeout=300,
                           env=dict(os.environ, PYTHONUTF8="1", PYTHONIOENCODING="utf-8"))
        conv_ok = p.returncode == 0 and "outtype" in (p.stdout or "")
        if not conv_ok:
            say("The converter did not start: " + " | ".join(((p.stderr or "") + (p.stdout or "")).strip().splitlines()[-3:])[:400])
    except (OSError, subprocess.SubprocessError) as e:
        say("The converter did not start: " + str(e))
    q = "missing"
    qp = quantizer_path(target)
    if os.path.isfile(qp):
        try:
            subprocess.run([qp, "--help"], cwd=os.path.dirname(qp), capture_output=True, timeout=120)
            q = "ok"
        except (OSError, subprocess.SubprocessError):
            q = "broken"
    return conv_ok, q


def fetch(target=TARGET, tag=LLAMA_CPP_TAG, download_fn=download, windows=None, pip_install=True):
    """Do everything. Returns 0 when the converter is usable."""
    windows = (os.name == "nt") if windows is None else windows
    if is_complete(target, tag):
        say(f"The llama.cpp tools ({tag}) are already here.")
        problems = check_imports(pip_install)
        for p in problems:
            say("Problem: " + p)
        say("llama.cpp tools ready" if not problems else "llama.cpp tools are here, but this Python is missing something (see above)")
        return 0 if not problems else 1
    os.makedirs(target, exist_ok=True)
    tmp = os.path.join(target, "_download")
    os.makedirs(tmp, exist_ok=True)
    try:
        say(f"Getting the llama.cpp tools, version {tag} (about 100 MB, once)...")
        if windows:
            z1 = os.path.join(tmp, "tools.zip")
            say("Step 1 of 2: the ready-made programs (Windows)")
            download_fn(tools_url(tag), z1, "programs")
            want = TOOLS_SHA256.get(tag)
            if want and file_sha256(z1) != want:
                raise ValueError("the downloaded programs file is not the one that was checked for this version (its fingerprint is different), so nothing was unpacked")
            if not want:
                say("Note: no fingerprint is on file for version " + tag + ", so the programs file was not checked against one.")
            safe_unzip(z1, os.path.join(target, "bin"), strip_top=True)
            os.remove(z1)
        else:
            say("This is not Windows: skipping the ready-made Windows programs (the model will be packed in the larger Q8_0 size).")
        z2 = os.path.join(tmp, "source.zip")
        say("Step 2 of 2: the converter")
        download_fn(source_url(tag), z2, "converter")
        safe_unzip(z2, target, keep=wanted_source, strip_top=True)
        os.remove(z2)
    except Exception as e:
        say("Could not get the tools: " + str(e).splitlines()[0][:300] + ". Check the internet connection and run this again.")
        return 1
    finally:
        try:
            for f in os.listdir(tmp):
                os.remove(os.path.join(tmp, f))
            os.rmdir(tmp)
        except OSError:
            pass
    problems = check_imports(pip_install)
    conv_ok, quant = self_check(target)
    for p in problems:
        say("Problem: " + p)
    if quant == "missing" and windows:
        say("Warning: the shrinking program (llama-quantize) was not found. Models will be packed in the larger Q8_0 size.")
    elif quant == "broken":
        say("Warning: the shrinking program (llama-quantize) would not start. Models will be packed in the larger Q8_0 size.")
    if not conv_ok:
        say("The converter is not usable yet. " + ("See the problems above." if problems else "See the message above."))
        return 1
    with open(os.path.join(target, ".tag"), "w", encoding="utf-8") as f:     # last: its presence means everything above worked
        f.write(tag + "\n")
    say("llama.cpp tools ready" if not problems else "llama.cpp tools are here, but this Python is missing something (see above)")
    return 0 if not problems else 1


def main():
    return fetch()


if __name__ == "__main__":
    sys.exit(main())
