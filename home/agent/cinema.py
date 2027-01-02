"""TrivediAI Ad Maker, the "Cinematic" style (Jan 2 2027, owner: "Yes do both live"). Used by trivedi_home.py; without this file ads are made as before.
What it adds to a normal ad: a directed plan (hook, build, one turn, one clear ending; shot sizes and one camera move per shot), one film look
over every scene (brightness and color are first brought together, then graded), music that drops under the voice, a short hush and a low hit
at the turn, an even loudness, and a look at the finished frames (words over a face move to the top, hard-to-read words get a darker band).
The rules the AI may forget (two same framings or moves in a row, more than one turn) are fixed here in code, not left to the model."""
import json, math, os, re, subprocess

SIZES = ('wide', 'medium', 'close')
MOVES = ('in', 'out', 'side', 'still')
LOOKS = ('warm', 'golden', 'cool', 'clean')

RULES = """

CINEMATIC STYLE. This ad must feel like a short film with ONE idea and ONE feeling. These rules replace "bright and professional" above:
- Scene 1 is the hook: the strongest image and the shortest, strongest line. Never a logo, a greeting or "welcome to". 2 to 3 seconds.
- Each next scene adds ONE new thing. One later scene (not the first) is the turn: the reveal, the contrast or the answer. Mark it with "turn": true.
- The last scene is one line and one action (come in, call, book).
- If the SCRIPT gives the exact words, keep them as they are; the style is then in the pictures. Leave gaps: fewer words than the limit is better. Never invent prices, awards, reviews or claims.
- Add to every scene: "size": "wide" (to place us), "medium" (an action) or "close" (hands, a face, a detail); "move": "in" (importance), "out" (reveal), "side" (scale) or "still" (tension). Never the same size twice in a row.
- "show": also say where the light comes from and the time of day, the same through the whole film.
- "caption": only for the one or two lines that matter most, at most 4 words.
- Next to "scenes", add "look": "warm", "golden", "cool" or "clean": the one color mood for the whole film.
- Do not copy characters, logos or scenes from known films."""

SIZE_WORDS = {'wide': 'Wide establishing shot.', 'medium': 'Medium shot at eye level.', 'close': 'Close-up, shallow depth of field, soft background.'}
MOVE_WORDS = {'in': 'The camera pushes in slowly and smoothly.', 'out': 'The camera pulls back slowly and smoothly.', 'side': 'The camera glides slowly sideways.', 'still': 'The camera is locked off and still; only the people and things in the picture move.'}
LIGHT = {'warm': 'Warm practical light, soft shadows.', 'golden': 'Golden late-afternoon light, long soft shadows.', 'cool': 'Cool blue evening light with small warm lamps.', 'clean': 'Soft natural daylight, clean colors.'}


def wanted(style, script):
    """The person picked it, or asked for it in words ("make it cinematic")."""
    return style == 'cinema' or (style != 'normal' and bool(re.search(r'\bcinematic\b', str(script or ''), re.I)))


def extras(sc):
    """The fields a normal ad does not have, only when they are valid."""
    out = {}
    if sc.get('size') in SIZES:
        out['size'] = sc['size']
    if sc.get('move') in MOVES:
        out['move'] = sc['move']
    if sc.get('turn') is True:
        out['turn'] = True
    return out


def direct(scenes):
    """Fixes what the planner forgot: sizes and moves that repeat, no turn or several."""
    n, psize, pmove = len(scenes), '', ''
    for i, sc in enumerate(scenes):
        size, move = sc.get('size'), sc.get('move')
        if size not in SIZES or size == psize:
            size = [s for s in (SIZES[i % 3], 'medium', 'close', 'wide') if s != psize][0]
        if move not in MOVES or move == pmove:
            move = [m for m in (('in', 'side', 'out', 'in')[i % 4], 'in', 'side') if m != pmove][0]
        sc['size'], sc['move'] = size, move
        psize, pmove = size, move
    turns = [i for i, sc in enumerate(scenes) if sc.pop('turn', None) is True and i > 0]
    if n > 1:
        scenes[turns[0] if turns else min(n - 1, max(1, round(n * 0.65)))]['turn'] = True
    return scenes


def look_of(raw):
    return raw if raw in LOOKS else 'warm'


def picture_words(sc, look):
    return ' ' + SIZE_WORDS[sc.get('size') or 'medium'] + ' ' + LIGHT[look_of(look)] + ' Photorealistic film still, natural skin, one clear subject, no text, no letters, no logos.'


def video_words(sc):
    return ' ' + MOVE_WORDS[sc.get('move') or 'in'] + ' Natural, realistic motion. One continuous shot.'


def zoom(move, fr):
    """zoompan for a photo shown as it is: 7 percent, easing in and out."""
    p = 'min(1,on/%d)' % max(1, fr)
    e = '(%s*%s*(3-2*%s))' % (p, p, p)
    mid = "x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)'"
    if move == 'out':
        return "z='1.07-0.07*%s':%s" % (e, mid)
    if move == 'side':
        return "z=1.07:x='(iw-iw/zoom)*%s':y='ih/2-(ih/zoom/2)'" % e
    if move == 'still':
        return "z=1:x=0:y=0"
    return "z='1+0.07*%s':%s" % (e, mid)


# ---------- one look ----------
def measure(ff, path):
    """Average brightness and color of a clip: (Y, U, V), or None."""
    try:
        p = subprocess.run([ff, '-hide_banner', '-i', path, '-vf', 'fps=2,scale=160:-2,format=yuv420p,signalstats,metadata=print:file=-', '-f', 'null', '-'], stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, timeout=120)
        t = p.stdout.decode('utf-8', 'replace')
        v = [[float(x) for x in re.findall(r'signalstats\.%sAVG=([\d.]+)' % k, t)] for k in 'YUV']
        return tuple(sum(x) / len(x) for x in v) if all(v) else None
    except Exception:
        return None


def middle(vals):
    s = sorted(vals)
    return s[len(s) // 2] if len(s) % 2 else (s[len(s) // 2 - 1] + s[len(s) // 2]) / 2


def match(stats):
    """For each scene: gamma and color shifts that bring it most of the way to the middle of the film (never all the way: a night shot stays night)."""
    have = [s for s in stats if s]
    if not have:
        return [(1.0, 0, 0)] * len(stats)
    ty, tu, tv = (middle([s[k] for s in have]) for k in range(3))
    ty = max(85.0, min(130.0, ty))
    out = []
    for s in stats:
        if not s:
            out.append((1.0, 0, 0))
            continue
        y = max(20.0, min(235.0, s[0]))
        g = math.log(y / 255) / math.log(ty / 255)
        out.append((round(max(0.8, min(1.25, 1 + (g - 1) * 0.6)), 3), int(round(max(-7, min(7, (tu - s[1]) * 0.6)))), int(round(max(-7, min(7, (tv - s[2]) * 0.6))))))
    return out


TONE = {
    'warm': "curves=r='0/0.02 0.5/0.525 1/1':b='0/0.035 0.5/0.475 1/0.95',eq=saturation=1.05",
    'golden': "curves=r='0/0.02 0.5/0.54 1/1':g='0/0.015 0.5/0.51 1/0.985':b='0/0.03 0.5/0.45 1/0.9',eq=saturation=1.08",
    'cool': "curves=r='0/0.015 0.5/0.48 1/0.985':b='0/0.05 0.5/0.525 1/1',eq=saturation=0.96",
    'clean': "eq=saturation=1.03",
}


def grade(fix, look):
    g, du, dv = fix
    return ("format=yuv420p,lutyuv=u='clip(val+%d,16,240)':v='clip(val+%d,16,240)',eq=gamma=%.3f,%s,"
            "curves=all='0/0.022 0.25/0.225 0.5/0.5 0.75/0.785 1/0.985',vignette=PI/7,noise=alls=4:allf=t,format=yuv420p") % (du, dv, g, TONE[look_of(look)])


# ---------- sound ----------
def turn_at(scenes, durs):
    t = 0.0
    for sc, d in zip(scenes, durs):
        if sc.get('turn') and t > 1.5:
            return round(t, 2)
        t += d
    return None


def sound(k_voice, k_music, turn, total):
    """The ffmpeg filter for the whole sound. k_voice: label of the finished voice ('vo') or None; k_music: input number of the music or None."""
    fc, mix = [], []
    if k_voice and k_music is not None:
        fc.append('[%s]asplit=2[voa][key]' % k_voice)
        mix.append('[voa]')
    elif k_voice:
        mix.append('[%s]' % k_voice)
    if k_music is not None:
        hush = ''
        if turn:      # the music goes almost quiet for half a second before the turn, then comes back with the hit
            a, b = turn - 0.9, turn - 0.35
            hush = "volume='if(lt(t,%.2f),1,if(lt(t,%.2f),1-0.92*(t-%.2f)/%.2f,if(lt(t,%.2f),0.08,1)))':eval=frame," % (a, b, a, b - a, turn)
        fc.append('[%d:a]aresample=48000,aformat=channel_layouts=stereo,volume=%.2f,%safade=t=in:d=0.3,afade=t=out:st=%.2f:d=2[mu0]' % (k_music, 0.42 if k_voice else 0.75, hush, max(0, total - 2)))
        if k_voice:
            fc.append('[mu0][key]sidechaincompress=threshold=0.025:ratio=7:attack=60:release=550[mu]')
            mix.append('[mu]')
        else:
            mix.append('[mu0]')
    if turn and mix:      # a soft rise into the turn and one low hit on it; both are made here, so there is no music to license
        fc.append("aevalsrc='0.55*exp(-2.6*t)*sin(2*PI*(42*t+7*(1-exp(-6*t))))':s=48000:d=1.8,aformat=channel_layouts=stereo,adelay=%d:all=1[hit]" % int(turn * 1000))
        r = min(1.3, turn - 0.1)
        fc.append("anoisesrc=d=%.2f:c=pink:r=48000:a=0.5,highpass=f=500,lowpass=f=4500,volume='0.22*pow(t/%.2f,2)':eval=frame,afade=t=out:st=%.2f:d=0.06,aformat=channel_layouts=stereo,adelay=%d:all=1[rise]" % (r, r, r - 0.06, int((turn - r) * 1000)))
        mix += ['[hit]', '[rise]']
    if not mix:
        return ''
    fc.append(''.join(mix) + ('amix=inputs=%d:normalize=0:duration=longest' % len(mix) if len(mix) > 1 else 'anull') + ',atrim=0:%.2f,loudnorm=I=-16:TP=-1.5:LRA=11,aresample=48000[aout]' % total)
    return ';'.join(fc)


# ---------- a look at the finished frames ----------
LOOK_ASK = ('This is one frame of a short video ad. It has words on it in a dark rounded box. Answer with JSON only: '
            '{"face": true if the box covers somebody\'s face, "hard": true if the words are hard to read}')


def frame_fix(answer):
    """What to change after the picture reader looked at a frame: '' (fine), 'top' or 'dark'."""
    try:
        a = json.loads(re.search(r'\{.*\}', str(answer), re.S).group(0))
    except Exception:
        return ''
    return 'top' if a.get('face') is True else 'dark' if a.get('hard') is True else ''
