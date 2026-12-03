"""Talking to Ollama on this PC: the HTTP address (chat, list, unload) and its command line (create, copy, remove). Standard library only."""
import base64
import json
import os
import re
import shutil
import subprocess
import sys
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


def modelfile_text(source, template, params, system="", projector=""):
    """A Modelfile with the answer layout (TEMPLATE) and stop words, so the new model is spoken to the way it was taught. A vision model has a second FROM line: its projector file."""
    lines = ["FROM " + source]
    if projector:
        lines.append("FROM " + projector)
    if template:
        lines.append('TEMPLATE """' + template.replace('"""', '\\"\\"\\"') + '"""')
    if system:
        lines.append('SYSTEM """' + system.replace('"""', '\\"\\"\\"') + '"""')
    for k, v in params:
        lines.append(f"PARAMETER {k} {v}")
    return "\n".join(lines) + "\n"


def create_model(url, name, source, base_model, work_dir, quantize=None, projector="", template=None, stops=None):
    """ollama create <name>.
    A .gguf source (the way for our Qwen 2.5 models): the Modelfile names the model file (and the vision projector file) and carries the chat layout itself. Ollama does not
    shrink a .gguf, so no --quantize is ever passed for it. A folder source (merged weights): the older way, kept for older Ollama versions."""
    is_gguf = str(source).lower().endswith(".gguf")
    # A folder source copies the chat layout only from a model of the same family (Qwen 2.5). Otherwise Ollama reads the layout from the new weights themselves.
    info = {}
    if not is_gguf and base_model and "qwen2.5" in str(base_model).lower().replace("qwen2.5vl", "qwen2.5"):
        info = show(url, base_model)

    def rel_path(p):
        try:
            rel = os.path.relpath(p, work_dir)
            if not rel.startswith(".."):
                return "./" + rel.replace("\\", "/")
        except ValueError:
            pass
        return p
    source = rel_path(source)
    if is_gguf:
        params = [("stop", '"' + s + '"') for s in (stops or [])]
        mf = modelfile_text(source, template or "", params, "", projector=rel_path(projector) if projector else "")
    else:
        mf = modelfile_text(source, template or info.get("template", ""), parse_parameters(info.get("parameters", "")) + [("stop", '"' + s + '"') for s in (stops or [])], "")
    os.makedirs(work_dir, exist_ok=True)
    path = os.path.join(work_dir, "Modelfile")
    with open(path, "w", encoding="utf-8") as f:
        f.write(mf)
    args = ["create", name, "-f", "Modelfile"] + (["--quantize", quantize] if quantize and not is_gguf else [])
    run_cli(args, cwd=work_dir)   # run inside the folder: the Modelfile names its weights with a short path (the full one has spaces)
    return path


def ollama_version(url):
    """Ollama's version as a tuple of numbers, e.g. (0, 40, 19). An empty tuple when it can not be read."""
    try:
        v = str(_req(url, "/api/version", timeout=10).get("version", ""))
    except Exception:
        return ()
    m = re.match(r"^v?(\d+(?:\.\d+)*)", v.strip())
    return tuple(int(x) for x in m.group(1).split(".")) if m else ()


def copy_model(src, dst):
    run_cli(["cp", src, dst], timeout=600)


def remove_model(name):
    try:
        run_cli(["rm", name], timeout=600)
    except OllamaError:
        pass


# ------------- packing merged weights into GGUF files with llama.cpp (Ollama 0.40 can no longer do it for Qwen 2.5) -------------
# The chat layout of Qwen models (ChatML). Same words train.chatml_pair teaches: <|im_start|>role, a new line, the text, <|im_end|>, a new line.
CHATML_TEMPLATE = """{{- if .System -}}
<|im_start|>system
{{ .System }}<|im_end|>
{{- end -}}
{{- range $i, $_ := .Messages }}
{{- $last := eq (len (slice $.Messages $i)) 1 -}}
{{- if eq .Role "user" }}
<|im_start|>user
{{ .Content }}<|im_end|>
{{- else if eq .Role "assistant" }}
<|im_start|>assistant
{{ if .Content }}{{ .Content }}{{ if not $last }}<|im_end|>
{{- else -}}<|im_end|>{{- end -}}
{{- end -}}
{{- end -}}
{{- if and (ne .Role "assistant") $last }}
<|im_start|>assistant
{{ end -}}
{{- end }}"""
CHATML_STOPS = ["<|im_start|>", "<|im_end|>"]

MIN_FINISHED_BYTES = 100 * 2 ** 20      # a .gguf smaller than this is not a finished model (the test can lower it)
NEED_FREE_Q4 = 22 * 2 ** 30             # 15 GB f16 file + 5 GB result, with the quantizer
NEED_FREE_Q8 = 10 * 2 ** 30             # q8_0 straight from the converter: only the 8 GB result
CHILD_TIMEOUT = 3 * 3600


def llamacpp_dir():
    return os.environ.get("LLAMA_CPP_DIR") or os.path.join(os.path.dirname(os.path.abspath(__file__)), "llama.cpp")


def find_llamacpp():
    """{"dir", "conv", "quant"}: conv and quant are file paths, or "" when not there."""
    d = llamacpp_dir()
    conv = os.path.join(d, "convert_hf_to_gguf.py")
    names = ("llama-quantize.exe", "llama-quantize") if os.name == "nt" else ("llama-quantize", "llama-quantize.exe")
    quant = ""
    for sub in ("", "bin", os.path.join("build", "bin")):
        for n in names:
            p = os.path.join(d, sub, n)
            if os.path.isfile(p) and not quant:
                quant = p
    return {"dir": d, "conv": conv if os.path.isfile(conv) else "", "quant": quant}


def _child_env():
    env = dict(os.environ)
    env.update({"PYTHONUTF8": "1", "PYTHONIOENCODING": "utf-8", "HF_HUB_OFFLINE": "1"})
    env.pop("NO_LOCAL_GGUF", None)      # so the converter uses the gguf-py folder that comes with it
    return env


def _log_tail(path, n=800):
    try:
        with open(path, "rb") as f:
            f.seek(0, 2)
            f.seek(max(0, f.tell() - 4 * n))
            raw = f.read().decode("utf-8", "replace")
    except OSError:
        return ""
    raw = _ANSI.sub("", raw).replace("\r", "\n")
    return " | ".join(x.strip() for x in raw.splitlines() if x.strip())[-n:]


def _run_logged(args, cwd, log_path, step):
    """Run one program with its output going to a log file. Returns the exit code; raises OllamaError only on a timeout or when the program can not start."""
    with open(log_path, "ab") as log:
        log.write(("\n===== " + step + ": " + " ".join(args) + "\n").encode("utf-8", "replace"))
        log.flush()
        try:
            return subprocess.run(args, stdout=log, stderr=subprocess.STDOUT, cwd=cwd, env=_child_env(), timeout=CHILD_TIMEOUT).returncode
        except subprocess.TimeoutExpired:
            raise OllamaError(step + " took more than 3 hours and was stopped. Details: " + log_path)
        except OSError as e:
            raise OllamaError(step + " could not be started (" + str(e) + ").")


def _remove(p):
    try:
        os.remove(p)
    except OSError:
        pass


def _finished(path):
    try:
        return os.path.getsize(path) >= MIN_FINISHED_BYTES
    except OSError:
        return False


def export_gguf_llamacpp(merged_dir, out_dir, vision=False, say=None):
    """Merged weights -> GGUF file(s) with the llama.cpp tools (see get_llamacpp.py). Returns None when the converter is not there, else
    {"model": path, "projector": path or "", "quant": "Q4_K_M" or "Q8_0"}. Raises OllamaError (plain words) when a step fails."""
    say = say or (lambda m: None)
    tools = find_llamacpp()
    if not tools["conv"]:
        return None
    os.makedirs(out_dir, exist_ok=True)
    log = os.path.join(out_dir, "convert.log")
    q4, q8 = os.path.join(out_dir, "model-q4_k_m.gguf"), os.path.join(out_dir, "model-q8_0.gguf")
    proj = os.path.join(out_dir, "mmproj-f16.gguf")

    def convert(outtype, target, extra, step):
        part = target + ".part"
        _remove(part)
        rc = _run_logged([sys.executable, tools["conv"], merged_dir, "--outtype", outtype, "--outfile", part] + extra, tools["dir"], log, step)
        if rc != 0 or not os.path.isfile(part):
            _remove(part)
            raise OllamaError(step + " failed (exit code " + str(rc) + "). Last lines of the log: " + _log_tail(log))
        os.replace(part, target)

    def make_projector():
        if not vision:
            return ""
        if not _finished(proj):
            say("Making the picture-reading part of the model...")
            convert("f16", proj, ["--mmproj"], "Making the picture-reading file")
        return proj

    if _finished(q4):
        say("Using the packed model file made earlier (Q4_K_M).")
        return {"model": q4, "projector": make_projector(), "quant": "Q4_K_M"}
    if _finished(q8):
        say("Using the packed model file made earlier (Q8_0).")
        return {"model": q8, "projector": make_projector(), "quant": "Q8_0"}

    free = shutil.disk_usage(out_dir).free
    gb = lambda n: str(round(n / 2 ** 30, 1)) + " GB"
    use_quant = bool(tools["quant"])
    if use_quant and free < NEED_FREE_Q4:
        if free < NEED_FREE_Q8:
            raise OllamaError("Not enough free disk space to pack the model: " + gb(free) + " is free, about " + gb(NEED_FREE_Q8) + " is needed. Free some space and start again; the practice is kept.")
        say("Only " + gb(free) + " is free (" + gb(NEED_FREE_Q4) + " is needed for the smallest size), so the model is packed in the larger Q8_0 size instead.")
        use_quant = False
    elif not use_quant and free < NEED_FREE_Q8:
        raise OllamaError("Not enough free disk space to pack the model: " + gb(free) + " is free, about " + gb(NEED_FREE_Q8) + " is needed. Free some space and start again; the practice is kept.")

    if use_quant:
        f16 = os.path.join(out_dir, "model-f16.gguf")
        say("Packing the model, step 1 of 2 (this takes a while)...")
        convert("f16", f16, [], "Converting the model")
        part = q4 + ".part"
        _remove(part)
        say("Packing the model, step 2 of 2 (making it smaller)...")
        rc = _run_logged([tools["quant"], f16, part, "Q4_K_M"], tools["dir"], log, "Making the model smaller")
        if rc == 0 and os.path.isfile(part):
            os.replace(part, q4)
            _remove(f16)
            return {"model": q4, "projector": make_projector(), "quant": "Q4_K_M"}
        _remove(part)
        _remove(f16)
        say("The shrinking program did not work (" + (_log_tail(log, 200) or "exit code " + str(rc)) + "). Using the larger Q8_0 size instead.")
    elif not tools["quant"]:
        say("The shrinking program (llama-quantize) is not here, so the model is packed in the larger Q8_0 size. Run 'Get AI tools.cmd' to get it.")
    say("Packing the model in Q8_0 size (this takes a while)...")
    convert("q8_0", q8, [], "Converting the model")
    return {"model": q8, "projector": make_projector(), "quant": "Q8_0"}
