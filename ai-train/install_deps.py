#!/usr/bin/env python3
"""Installs what training needs into this folder's own Python (the .venv made by "Train AI.cmd"): PyTorch for the NVIDIA card, Unsloth and friends.
Runs once; "Train AI.cmd" skips it when .venv\\deps-ok.txt exists. Delete that file to install again.
"""
import os
import re
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
MARKER_VERSION = "1"
PACKAGES = ["unsloth", "unsloth_zoo", "trl", "peft", "accelerate", "datasets", "bitsandbytes", "transformers", "tokenizers", "pillow", "sentencepiece", "protobuf"]


def cuda_indexes(nvidia_smi_text):
    """PyTorch download addresses to try, best first, for the CUDA version the NVIDIA driver reports ('CUDA Version: 13.3').
    Newer cards (RTX 50 series, Blackwell) need cu128 or newer."""
    m = re.search(r"CUDA Version:\s*(\d+)\.(\d+)", nvidia_smi_text or "")
    if not m:
        return []
    ver = (int(m.group(1)), int(m.group(2)))
    tags = [t for t, v in (("cu130", (13, 0)), ("cu128", (12, 8)), ("cu126", (12, 6)), ("cu124", (12, 4))) if ver >= v]
    return ["https://download.pytorch.org/whl/" + t for t in tags]


def pick_cuda_index(nvidia_smi_text):
    idx = cuda_indexes(nvidia_smi_text)
    return idx[0] if idx else None


def cuda_ok():
    r = subprocess.run([sys.executable, "-c", "import torch,sys;sys.exit(0 if torch.cuda.is_available() else 1)"], capture_output=True)
    return r.returncode == 0


def pip(*args):
    return subprocess.run([sys.executable, "-m", "pip"] + list(args)).returncode


def main():
    try:
        smi = subprocess.run(["nvidia-smi"], capture_output=True, text=True, timeout=30).stdout
    except (OSError, subprocess.SubprocessError):
        smi = ""
    indexes = cuda_indexes(smi)
    if not indexes:
        print("\nThis PC does not show an NVIDIA graphics card driver (or it is too old).\n"
              "Install the newest NVIDIA driver from nvidia.com (GeForce Game Ready or Studio driver), restart, and try again.")
        return 3
    if pip("install", "--upgrade", "pip") != 0:
        return 4
    # Unsloth first: pip may replace PyTorch with a version that has no graphics-card support, so PyTorch is installed AFTER it, forced.
    print("Installing Unsloth and the other training tools (this takes several minutes)...")
    if pip("install", *PACKAGES) != 0:
        print("\nThe training tools could not be installed. If the messages above mention 'Microsoft Visual C++' or 'Build Tools', install\n"
              "'Build Tools for Visual Studio' (free, from visualstudio.microsoft.com, tick 'Desktop development with C++') and try again.")
        return 5
    if not cuda_ok():
        done = False
        for index in indexes[:2]:      # the newest first (cu130), then cu128: both work on RTX 50 cards
            print("Installing the graphics-card version of PyTorch from", index)
            if pip("install", "--upgrade", "--force-reinstall", "torch", "torchvision", "--index-url", index) == 0 and cuda_ok():
                done = True
                break
        if not done:
            print("\nPyTorch was installed but cannot use the NVIDIA card. Check the internet connection, update the NVIDIA driver, restart the PC and try again.")
            return 6
    print(subprocess.run([sys.executable, "-c", "import torch;print('PyTorch sees', torch.cuda.get_device_name(0))"], capture_output=True, text=True).stdout.strip())
    with open(os.path.join(os.path.dirname(sys.executable), "..", "deps-ok.txt"), "w") as f:
        f.write(MARKER_VERSION + "\n")
    print("\nEverything needed is installed.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
