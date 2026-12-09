"""Shared helpers for the AI training tools: where files live, plain-English messages, the AI PC's config.json.

Everything private (the owner's books, the question lists) lives under data/ and out/ next to these files, on the AI PC only.
data/ and out/ are in .gitignore. Nothing in this folder ever sends data anywhere except to Ollama on this same PC.
"""
import json
import os
import random
import sys
import time

ROOT = os.path.dirname(os.path.abspath(__file__))
DATA = os.environ.get("AITRAIN_DATA") or os.path.join(ROOT, "data")
PRIVATE = os.path.join(DATA, "private")      # the owner's own books and the masked question list: never leaves this PC
OUT = os.environ.get("AITRAIN_OUT") or os.path.join(ROOT, "out")
LOG = os.path.join(ROOT, "train.log")
SKILLS = ("ledger", "hotel", "id", "reply")  # A, B, C, D
SKILL_INFO = {
    "ledger": {"letter": "A", "name": "Bookkeeping", "model": "trivedi-ledger", "config_key": "ledgerModel", "base_key": "textModel", "base_default": "qwen2.5:7b", "file": "ledger"},
    "hotel": {"letter": "B", "name": "Ask Hotel Desk", "model": "trivedi-hotel-ask", "config_key": "hotelAskModel", "base_key": "textModel", "base_default": "qwen2.5:7b", "file": "hotel"},
    "id": {"letter": "C", "name": "Reading IDs", "model": "trivedi-idread", "config_key": "idReadModel", "base_key": "visionModel", "base_default": "qwen2.5vl:7b", "file": "id"},
    "reply": {"letter": "D", "name": "Guest replies", "model": "trivedi-guest-reply", "config_key": "guestReplyModel", "base_key": "textModel", "base_default": "qwen2.5:7b", "file": "reply"},
}
EVAL_FRACTION = 0.15
SEED = 20261203


def ensure_dirs():
    for d in (DATA, PRIVATE, OUT):
        os.makedirs(d, exist_ok=True)


def safe_print(text=""):
    """print() that never crashes on an old Windows console that can not show an arrow or an accent."""
    try:
        print(text, flush=True)
    except UnicodeEncodeError:
        print(str(text).encode("ascii", "replace").decode("ascii"), flush=True)


def say(msg="", quiet=False):
    """Print a plain-English line and keep it in train.log (never any private data: only counts and names of steps)."""
    line = time.strftime("%Y-%m-%d %H:%M:%S ") + str(msg)
    try:
        with open(LOG, "a", encoding="utf-8") as f:
            f.write(line + "\n")
    except OSError:
        pass
    if not quiet:
        safe_print(msg)


def rng(salt=""):
    return random.Random(f"{SEED}:{salt}")


def write_jsonl(path, rows):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        for r in rows:
            f.write(json.dumps(r, ensure_ascii=False, separators=(",", ":")) + "\n")


def read_jsonl(path, limit=None):
    out = []
    if not os.path.exists(path):
        return out
    with open(path, encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if line:
                out.append(json.loads(line))
                if limit and len(out) >= limit:
                    break
    return out


def read_json(path, default=None):
    try:
        with open(path, encoding="utf-8-sig") as f:
            return json.load(f)
    except (OSError, ValueError):
        return default


def write_json(path, obj):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False, indent=1)
    os.replace(tmp, path)


# ---------- the AI PC program's settings (config.json of Ledger Desk AI) ----------
def ai_home():
    """The folder of ledger-desk-ai.js and its config.json (made by 'Start Ledger Desk AI.cmd')."""
    if os.environ.get("LDAI_HOME"):
        return os.environ["LDAI_HOME"]
    base = os.environ.get("LOCALAPPDATA") or os.path.expanduser("~")
    return os.path.join(base, "Programs", "Ledger Desk Server", "ledger-ai")


def config_path():
    return os.path.join(ai_home(), "config.json")


def read_config():
    return read_json(config_path(), {}) or {}


def current_model(skill, cfg=None):
    """The model this skill uses right now: the trained one from config.json, else the plain base model (same defaults as ledger-desk-ai.js)."""
    cfg = read_config() if cfg is None else cfg
    info = SKILL_INFO[skill]
    return (cfg.get(info["config_key"]) or "").strip() or (cfg.get(info["base_key"]) or info["base_default"])


def base_model(skill, cfg=None):
    cfg = read_config() if cfg is None else cfg
    info = SKILL_INFO[skill]
    return cfg.get(info["base_key"]) or info["base_default"]


def ollama_url(cfg=None):
    cfg = read_config() if cfg is None else cfg
    return (cfg.get("ollama") or "http://127.0.0.1:11434").rstrip("/")


def set_config_models(updates):
    """Change only the model names in config.json (the key and everything else stay as they are). Written in one piece so the AI program never reads half a file."""
    path = config_path()
    cfg = read_json(path, None)
    if cfg is None:
        raise RuntimeError("config.json of the Ledger Desk AI program was not found at " + path)
    for k, v in updates.items():
        if k not in ("ledgerModel", "hotelAskModel", "idReadModel", "guestReplyModel"):
            raise ValueError("not a model setting: " + k)
        cfg[k] = v
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(cfg, f, indent=2)
    os.replace(tmp, path)


def lock_path():
    return os.path.join(DATA, "training.lock")


def set_training_lock(stage):
    os.makedirs(DATA, exist_ok=True)
    write_json(lock_path(), {"at": int(time.time() * 1000), "stage": stage})


def clear_training_lock():
    try:
        os.remove(lock_path())
    except OSError:
        pass


def plain_error(e):
    """A short sentence for the owner, never a Python traceback."""
    s = str(e).strip().splitlines()[0] if str(e).strip() else e.__class__.__name__
    return s[:300]


def python_ok():
    return sys.version_info >= (3, 9)
