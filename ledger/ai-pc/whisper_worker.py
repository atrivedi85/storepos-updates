"""Speech-to-text worker for the AI PC (started by ledger-desk-ai.js, never by hand).

It reads one JSON request per line on stdin and writes one JSON answer per line on stdout:
  in : {"id": "ab12", "path": "C:\\...\\clip.wav", "lang": "en", "hint": "Room 101, King, Maria"}
  out: {"id": "ab12", "ok": true, "text": "..."}   or   {"id": "ab12", "ok": false, "error": "..."}
The model (Whisper large-v3-turbo) is loaded once and stays loaded. It runs in fp16 on the graphics card, or on the CPU if there is none.
Audio is a 16 kHz mono 16-bit WAV file that the caller deletes right after the answer. Nothing is logged here: no audio and no text.
"""
import json
import os
import sys
import wave

# Anything a library prints must not end up in the answer channel: keep the real stdout for answers only.
OUT = sys.stdout
sys.stdout = sys.stderr
os.environ.setdefault("HF_HUB_DISABLE_TELEMETRY", "1")
os.environ.setdefault("TOKENIZERS_PARALLELISM", "false")

MODEL = os.environ.get("WHISPER_MODEL", "openai/whisper-large-v3-turbo")


def say(obj):
    OUT.write(json.dumps(obj, ensure_ascii=False) + "\n")
    OUT.flush()


def load():
    import torch
    from transformers import pipeline
    cuda = torch.cuda.is_available()
    pipe = pipeline(
        "automatic-speech-recognition",
        model=MODEL,
        torch_dtype=torch.float16 if cuda else torch.float32,
        device="cuda:0" if cuda else "cpu",
    )
    return pipe, cuda


def read_wav(path):
    import numpy as np
    with wave.open(path, "rb") as w:
        if w.getframerate() != 16000 or w.getnchannels() != 1 or w.getsampwidth() != 2:
            raise ValueError("The recording must be 16 kHz mono.")
        raw = w.readframes(w.getnframes())
    return np.frombuffer(raw, dtype=np.int16).astype(np.float32) / 32768.0


def transcribe(pipe, cuda, path, lang, hint):
    audio = read_wav(path)
    if audio.size < 1600:  # shorter than 0.1 s
        return ""
    kw = {"language": lang or "en", "task": "transcribe"}
    prompt = (hint or "").strip()[:400]
    if prompt:
        try:
            ids = pipe.tokenizer.get_prompt_ids(prompt, return_tensors="pt")
            if cuda:
                ids = ids.to("cuda:0")
            res = pipe({"raw": audio, "sampling_rate": 16000}, chunk_length_s=30, generate_kwargs={**kw, "prompt_ids": ids})
            text = (res.get("text") or "").strip()
            # the model sometimes repeats the hint when it hears nothing: drop that
            return "" if text.strip(" .,") == prompt.strip(" .,") else text
        except Exception:
            pass  # hint words are only a help: try again without them
    res = pipe({"raw": audio, "sampling_rate": 16000}, chunk_length_s=30, generate_kwargs=kw)
    return (res.get("text") or "").strip()


def main():
    try:
        pipe, cuda = load()
    except Exception as e:  # missing packages, no model, out of memory
        say({"ready": False, "error": "The speech model could not start: " + str(e)[:200]})
        return 1
    say({"ready": True, "cuda": bool(cuda)})
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        rid = ""
        try:
            req = json.loads(line)
            rid = str(req.get("id", ""))
            text = transcribe(pipe, cuda, str(req["path"]), str(req.get("lang") or "en")[:8], str(req.get("hint") or ""))
            say({"id": rid, "ok": True, "text": text})
        except Exception as e:
            say({"id": rid, "ok": False, "error": str(e)[:200]})
    return 0


if __name__ == "__main__":
    sys.exit(main())
