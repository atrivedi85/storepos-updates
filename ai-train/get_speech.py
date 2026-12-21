#!/usr/bin/env python3
"""Gets the speech-to-text AI ready (run by "Get speech AI.cmd"): installs anything missing into this folder's own Python (.venv),
then downloads the Whisper large-v3-turbo model once (about 1.6 GB) into the Hugging Face cache, so the first real use is fast.
Safe to run again. It does not touch Ollama or the trained models."""
import importlib
import subprocess
import sys

MODEL = "openai/whisper-large-v3-turbo"
NEEDED = [("numpy", "numpy"), ("transformers", "transformers"), ("accelerate", "accelerate"), ("torch", None)]


def have(mod):
    try:
        importlib.import_module(mod)
        return True
    except Exception:
        return False


def main():
    missing = [pip for mod, pip in NEEDED if pip and not have(mod)]
    if not have("torch"):
        print("  PyTorch is not installed here. Double-click \"Train AI.cmd\" once first, then come back to this file.")
        return 2
    if missing:
        print("  Installing:", ", ".join(missing), "...")
        if subprocess.run([sys.executable, "-m", "pip", "install", "--upgrade"] + missing).returncode != 0:
            print("  The installation did not finish. Check the internet and try again.")
            return 1
    import torch
    print("  Graphics card:", "found" if torch.cuda.is_available() else "NOT found (speech will be slow on the processor)")
    print("  Downloading the speech model (once, about 1.6 GB) ...")
    from transformers import pipeline
    cuda = torch.cuda.is_available()
    pipeline("automatic-speech-recognition", model=MODEL, torch_dtype=torch.float16 if cuda else torch.float32, device="cuda:0" if cuda else "cpu")
    print("  The speech model is ready.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
