"""pc_draw.py: TrivediAI pictures on the owner's Windows PC (RTX 5080), Dec 18 2026.

It answers the same command the Mac's picture tool (draw-things-cli) gets from trivedi_home.py, so the main program does not
need to know which computer it runs on:

    python pc_draw.py generate --model z-image-turbo.ready --prompt "..." --width 1280 --height 768 --output result.png
                               [--image start.png --crop --strength 0.65] [--models-dir C:\\TrivediHome\\Models] [--seed 7]

The model is Z-Image Turbo (Tongyi-MAI/Z-Image-Turbo, the same picture model the Mac uses), run with Hugging Face diffusers on
the graphics card. setup-pc.ps1 downloads it once into the models folder; with --no-download-missing nothing is ever downloaded
here. Videos are made on the Mac: --frames is refused. Progress is printed as "Generating 40%" lines, like the Mac's tool.
"""
import argparse
import os
import sys

REPO = os.environ.get('PC_DRAW_REPO', 'Tongyi-MAI/Z-Image-Turbo')


def args():
    p = argparse.ArgumentParser(prog='pc_draw')
    p.add_argument('verb')
    p.add_argument('--model', default='')
    p.add_argument('--prompt', default='')
    p.add_argument('--width', type=int, default=1024)
    p.add_argument('--height', type=int, default=1024)
    p.add_argument('--output', default='')
    p.add_argument('--image', action='append', default=[])
    p.add_argument('--crop', action='store_true')
    p.add_argument('--strength', type=float, default=0.65)
    p.add_argument('--models-dir', dest='models_dir', default='')
    p.add_argument('--frames', type=int, default=0)
    p.add_argument('--seed', type=int, default=-1)
    p.add_argument('--steps', type=int, default=9)       # Z-Image Turbo: 8 steps (9 scheduler steps)
    p.add_argument('--no-download-missing', dest='offline', action='store_true')
    a, _rest = p.parse_known_args()                      # other Mac-tool words (--local, --disable-preview, --video-format ...) are ignored
    return a


def fit(img, w, h):
    from PIL import Image, ImageOps
    return ImageOps.fit(img.convert('RGB'), (w, h), Image.LANCZOS)


def main():
    a = args()
    if a.verb != 'generate':
        print('pc_draw only makes pictures (generate).')
        return 2
    if a.frames:
        print('error: videos are made on the Mac, not on the PC.')
        return 2
    if not a.prompt or not a.output:
        print('error: a prompt and an output file are needed.')
        return 2
    w, h = max(256, a.width // 16 * 16), max(256, a.height // 16 * 16)
    if a.models_dir:
        os.environ.setdefault('HF_HOME', a.models_dir)
    if a.offline:
        os.environ['HF_HUB_OFFLINE'] = '1'
    print('Generating 1%', flush=True)
    import torch
    from diffusers import ZImageImg2ImgPipeline, ZImagePipeline
    if not torch.cuda.is_available():
        print('error: the graphics card (CUDA) is not available to the picture tool.')
        return 3
    cache = os.path.join(a.models_dir, 'hub') if a.models_dir else None
    Pipe = ZImageImg2ImgPipeline if a.image else ZImagePipeline
    pipe = Pipe.from_pretrained(REPO, torch_dtype=torch.bfloat16, cache_dir=cache)
    free = torch.cuda.mem_get_info()[0] / 1024 ** 3
    if free < 26:                                        # a 16 GB card: the text reader and the picture model take turns on it
        pipe.enable_model_cpu_offload()
    else:
        pipe.to('cuda')
    print('Generating 5%', flush=True)
    steps = max(2, a.steps)

    def tick(p, i, t, kw):
        print('Generating %d%%' % (5 + int(90 * (i + 1) / steps)), flush=True)
        return kw
    gen = torch.Generator('cuda').manual_seed(a.seed if a.seed >= 0 else int.from_bytes(os.urandom(4), 'little'))
    kw = dict(prompt=a.prompt, width=w, height=h, num_inference_steps=steps, guidance_scale=0.0, generator=gen, callback_on_step_end=tick)
    if a.image:
        from PIL import Image
        kw.update(image=fit(Image.open(a.image[0]), w, h), strength=max(0.05, min(1.0, a.strength)))
    img = pipe(**kw).images[0]
    os.makedirs(os.path.dirname(os.path.abspath(a.output)), exist_ok=True)
    img.save(a.output)
    print('Generating 100%', flush=True)
    return 0


if __name__ == '__main__':
    try:
        sys.exit(main())
    except Exception as x:                               # the main program shows the last line that says "error"
        print('error: ' + str(x)[:300], flush=True)
        sys.exit(1)
