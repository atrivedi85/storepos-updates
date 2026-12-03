"""Talking to Ollama on this PC: the HTTP address (chat, list, unload) and its command line (create, copy, remove). Standard library only."""
import base64
import json
import os
import re
import shutil
import subprocess
import urllib.error
import urllib.request

import common


class OllamaError(Exception):
    pass


def _req(url, path, body=None, timeout=60, method=None):
    data = json.dumps(body).encode("utf-8") if body is not None else None
    r = urllib.request.Request(url.rstrip("/") + path, data=data, method=method or ("POST" if data is not None else "GET"), headers={"Content-Type": "application/json"} if data is not None else {})
    try:
        with urllib.request.urlopen(r, timeout=timeout) as resp:
            raw = resp.read().decode("utf-8")
    except urllib.error.HTTPError as e:
        msg = e.read().decode("utf-8", "replace")
        try:
            msg = json.loads(msg).get("error", msg)
        except ValueError:
            pass
        raise OllamaError("Ollama said: " + msg[:200])
    except (urllib.error.URLError, OSError) as e:
        raise OllamaError("Ollama is not answering on this PC (" + str(getattr(e, "reason", e)) + "). Start Ollama and try again.")
    return json.loads(raw) if raw.strip() else {}


def list_models(url):
    return {m["name"] for m in _req(url, "/api/tags", timeout=10).get("models", [])}


def has_model(url, name):
    have = list_models(url)
    return name in have or (":" not in name and name + ":latest" in have)


def running_models(url):
    try:
        return [m["name"] for m in _req(url, "/api/ps", timeout=10).get("models", [])]
    except OllamaError:
        return []


def unload_all(url):
    """Free the graphics card: stop every model Ollama still holds in memory (the same as 'ollama stop <model>')."""
    names = running_models(url)
    for n in names:
        try:
            _req(url, "/api/generate", {"model": n, "keep_alive": 0}, timeout=60)
        except OllamaError:
            pass
    return names


def show(url, name):
    return _req(url, "/api/show", {"model": name}, timeout=30)


def image_b64(path):
    with open(path, "rb") as f:
        return base64.b64encode(f.read()).decode("ascii")


def chat(url, model, messages, schema=None, num_ctx=24576, num_predict=None, timeout=280, keep_alive="10m"):
    """One answer, like ledger-desk-ai.js chatJSON: temperature 0, the JSON shape given to Ollama as 'format'. messages may carry 'images' (base64 text)."""
    opts = {"temperature": 0, "num_ctx": num_ctx}
    if num_predict:
        opts["num_predict"] = num_predict
    body = {"model": model, "messages": messages, "stream": False, "options": opts, "keep_alive": keep_alive}
    if schema:
        body["format"] = schema
    if re.match(r"^qwen3", model, re.I):
        body["think"] = False
    r = _req(url, "/api/chat", body, timeout=timeout)
    return (r.get("message") or {}).get("content", "")


# ------------- the command line (needed to make a new model) -------------
def ollama_bin():
    return os.environ.get("OLLAMA_BIN") or shutil.which("ollama") or "ollama"


_ANSI = re.compile(r"\x1b\[[0-9;?]*[ -/]*[@-~]")


def run_cli(args, timeout=7200, cwd=None):
    try:
        p = subprocess.run([ollama_bin()] + args, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=timeout, cwd=cwd)
    except FileNotFoundError:
        raise OllamaError("The 'ollama' program was not found on this PC. Install Ollama (ollama.com) and try again.")
    except subprocess.TimeoutExpired:
        raise OllamaError("Ollama took too long to finish: " + " ".join(args[:2]))
    if p.returncode != 0:
        msg = _ANSI.sub("", (p.stderr or "") + "\n" + (p.stdout or "")).replace("\r", "\n")
        msg = " | ".join(x.strip() for x in msg.splitlines() if x.strip())[-600:]
        raise OllamaError("ollama " + " ".join(args[:2]) + " failed: " + (msg or "no message (exit code " + str(p.returncode) + ")"))
    return p.stdout


def parse_parameters(text):
    """The 'parameters' text of /api/show ('stop   "<|im_end|>"' lines) -> [(key, value)]."""
    out = []
    for line in str(text or "").splitlines():
        m = re.match(r"^\s*(\w+)\s+(.*?)\s*$", line)
        if m:
            out.append((m.group(1), m.group(2)))
    return out


def modelfile_text(source, template, params, system=""):
    """A Modelfile that takes the answer layout (TEMPLATE) and stop words from the plain model we started from, so the new model is spoken to exactly the same way."""
    lines = ["FROM " + source]
    if template:
        lines.append('TEMPLATE """' + template.replace('"""', '\\"\\"\\"') + '"""')
    if system:
        lines.append('SYSTEM """' + system.replace('"""', '\\"\\"\\"') + '"""')
    for k, v in params:
        lines.append(f"PARAMETER {k} {v}")
    return "\n".join(lines) + "\n"


def create_model(url, name, source, base_model, work_dir, quantize="q4_K_M"):
    """ollama create <name> from a folder of merged weights (or a .gguf file). The layout of the chat words is copied from base_model."""
    # Copy the chat layout only from a model of the same family (Qwen 2.5). Otherwise Ollama reads the layout from the new weights themselves.
    info = show(url, base_model) if base_model and "qwen2.5" in str(base_model).lower().replace("qwen2.5vl", "qwen2.5") else {}
    try:
        rel = os.path.relpath(source, work_dir)
        if not rel.startswith(".."):
            source = "./" + rel.replace("\\", "/")
    except ValueError:
        pass
    mf = modelfile_text(source, info.get("template", ""), parse_parameters(info.get("parameters", "")), "")
    os.makedirs(work_dir, exist_ok=True)
    path = os.path.join(work_dir, "Modelfile")
    with open(path, "w", encoding="utf-8") as f:
        f.write(mf)
    args = ["create", name, "-f", "Modelfile"] + (["--quantize", quantize] if quantize and not str(source).lower().endswith(".gguf") else [])
    run_cli(args, cwd=work_dir)   # run inside the folder: the Modelfile names its weights with a short path (the full one has spaces)
    return path


def copy_model(src, dst):
    run_cli(["cp", src, dst], timeout=600)


def remove_model(name):
    try:
        run_cli(["rm", name], timeout=600)
    except OllamaError:
        pass


def export_gguf_llamacpp(merged_dir, out_dir):
    """Optional: make the q4_k_m GGUF file with llama.cpp when the folder LLAMA_CPP_DIR (convert_hf_to_gguf.py and llama-quantize) exists. Returns the .gguf path or None."""
    home = os.environ.get("LLAMA_CPP_DIR", "")
    conv = os.path.join(home, "convert_hf_to_gguf.py")
    quant = next((p for p in (os.path.join(home, "llama-quantize.exe"), os.path.join(home, "llama-quantize"), os.path.join(home, "build", "bin", "llama-quantize")) if os.path.exists(p)), "")
    if not home or not os.path.exists(conv) or not quant:
        return None
    os.makedirs(out_dir, exist_ok=True)
    f16, q4 = os.path.join(out_dir, "model-f16.gguf"), os.path.join(out_dir, "model-q4_k_m.gguf")
    import sys
    subprocess.run([sys.executable, conv, merged_dir, "--outfile", f16, "--outtype", "f16"], check=True, capture_output=True)
    subprocess.run([quant, f16, q4, "Q4_K_M"], check=True, capture_output=True)
    try:
        os.remove(f16)
    except OSError:
        pass
    return q4
