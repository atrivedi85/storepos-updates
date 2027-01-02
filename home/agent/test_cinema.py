# Run:  TRIVEDI_HOME_CONFIG=<a config.json> python3 home/agent/test_cinema.py       KEEP=/some/folder keeps the two finished films
"""The Ad Maker's Cinematic style (Jan 2 2027). Real ffmpeg; the video AI, the chat model and the caption tool are pretended; made-up business."""
import io, json, os, shutil, struct, subprocess, sys, tempfile, unittest, wave, math
T = tempfile.mkdtemp()
if not os.environ.get('TRIVEDI_HOME_CONFIG'):
    with open(os.path.join(T, 'config.json'), 'w') as f:
        json.dump({'dataDir': os.path.join(T, 'data')}, f)
    os.environ['TRIVEDI_HOME_CONFIG'] = os.path.join(T, 'config.json')
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import cinema as C
import trivedi_home as th
FF = shutil.which('ffmpeg')


def tone(path, secs, f, amp=0.5):
    with wave.open(path, 'w') as w:
        w.setparams((1, 2, 24000, 0, 'NONE', ''))
        w.writeframes(b''.join(struct.pack('<h', int(32000 * amp * math.sin(2 * math.pi * f * i / 24000))) for i in range(int(secs * 24000))))


class Plan(unittest.TestCase):
    def test_who_gets_it(self):
        self.assertTrue(C.wanted('cinema', 'x')); self.assertTrue(C.wanted(None, 'Make a cinematic ad for my cafe'))
        self.assertFalse(C.wanted(None, 'an ad for my cinema')); self.assertFalse(C.wanted('normal', 'cinematic'))

    def test_direct(self):
        s = C.direct([{'size': 'wide', 'move': 'in', 'turn': True}, {'size': 'wide', 'move': 'in'}, {}, {'size': 'close', 'move': 'out', 'turn': True}, {'size': 'close', 'move': 'out', 'turn': True}])
        for a, b in zip(s, s[1:]):
            self.assertNotEqual(a['size'], b['size']); self.assertNotEqual(a['move'], b['move'])
        self.assertEqual([i for i, x in enumerate(s) if x.get('turn')], [3])
        self.assertEqual(sum(1 for x in C.direct([{}, {}, {}, {}]) if x.get('turn')), 1)
        self.assertNotIn('turn', C.direct([{}])[0])

    def test_extras_are_checked(self):
        sc = th.clean_scenes([{'show': 'a cup', 'size': 'huge', 'move': 'rm -rf', 'turn': 'yes'}, {'show': 'a cup', 'size': 'close', 'move': 'in', 'turn': True}])
        self.assertEqual(set(sc[0]), {'say', 'show', 'caption', 'seconds', 'photo'}); self.assertEqual((sc[1]['size'], sc[1]['move'], sc[1]['turn']), ('close', 'in', True))

    def test_frame_answer(self):
        self.assertEqual(C.frame_fix('{"face": true, "hard": true}'), 'top'); self.assertEqual(C.frame_fix('ok {"face": false, "hard": true}'), 'dark')
        for x in ('', 'no', '{"face": "maybe"}', '[1]'):
            self.assertEqual(C.frame_fix(x), '')

    def test_match_is_gentle(self):
        m = C.match([(40, 120, 135), (110, 128, 128), (200, 135, 120), None])
        self.assertLess(m[2][0], 1); self.assertGreater(m[0][0], 1); self.assertEqual(m[3], (1.0, 0, 0))
        self.assertTrue(all(0.8 <= g <= 1.25 and abs(u) <= 7 and abs(v) <= 7 for g, u, v in m))


@unittest.skipUnless(FF, 'needs ffmpeg')
class Film(unittest.TestCase):
    def setUp(self):
        self.t = tempfile.mkdtemp(); self.old = {k: getattr(th, k) for k in ('job_dir', 'ad_cfg', 'media_cfg', 'run_cli', 'free_chat_memory', 'cli_cmd', 'job_brand_dir', 'ai_models', 'ollama', 'auto_end_card')}
        th.job_dir = lambda i: os.path.join(self.t, i); self.brand = os.path.join(self.t, 'brand'); os.makedirs(self.brand)
        cap = os.path.join(self.t, 'caption')
        with open(cap, 'w') as f:
            f.write('#!/bin/bash\n%s -y -f lavfi -i "color=black@0.0:s=$4x$6,format=rgba,drawbox=x=iw*0.2:y=ih*0.76:w=iw*0.6:h=ih*0.07:color=black@0.72:t=fill:replace=1" -frames:v 1 "$8" 2>/dev/null\n' % FF)
        os.chmod(cap, 0o755)
        th.ad_cfg = lambda: {'ffmpeg': FF, 'python': 'py', 'tts': 'tts', 'caption': cap}
        th.media_cfg = lambda: {'modelsDir': '', 'videoModel': 'v', 'imageModel': 'i'}; th.cli_cmd = lambda m: ['draw']
        th.free_chat_memory = lambda f: None; th.job_brand_dir = lambda j: self.brand; th.auto_end_card = lambda W, H, d, f, b: None
        self.prompts, self.eyes = [], '{"face": false, "hard": false}'
        th.ai_models = lambda: [{'name': 'qwen3-vl:30b'}]
        th.ollama = lambda p, data=None, timeout=20: io.BytesIO(json.dumps({'message': {'content': self.eyes}}).encode())
        th.run_cli = self.cli

    def tearDown(self):
        for k, v in self.old.items():
            setattr(th, k, v)
        shutil.rmtree(self.t, ignore_errors=True)

    def cli(self, cmd, logf):
        if cmd[0] == 'py':
            spec = json.load(open(cmd[2])); os.makedirs(cmd[3], exist_ok=True)
            for i, l in enumerate(spec['lines']):
                if l:
                    tone(os.path.join(cmd[3], 'line%d.wav' % (i + 1)), 1.6, 300)
            return 0
        self.prompts.append(cmd[cmd.index('--prompt') + 1]); out = cmd[-1] if '--output' == cmd[-2] else cmd[cmd.index('--output') + 1]
        k = len(self.prompts) // 2
        src = ('mandelbrot=s=352x640:r=25,eq=brightness=%s' % (-0.3, 0.0, 0.3)[k % 3]) if out.endswith('.mp4') else 'testsrc=s=352x640'
        subprocess.run([FF, '-y', '-f', 'lavfi', '-i', src] + (['-t', '3', '-pix_fmt', 'yuv420p'] if out.endswith('.mp4') else ['-frames:v', '1']) + [out], check=True, capture_output=True)
        return 0

    def make(self, style=None, music=True, voice='woman', jid='a1'):
        if music:
            tone(os.path.join(self.brand, 'music.wav'), 5, 900, 0.5)
        os.makedirs(th.job_dir(jid))
        j = {'id': jid, 'kind': 'ad', 'phase': 'make', 'state': 'working', 'shape': 'tall', 'voice': voice, 'lang': 'en', 'files': {}, 'photos': 'move', 'length': 12, 'script': 'x', 'look': 'golden',
             'scenes': [{'say': 'One.', 'show': 'Scene one', 'caption': '', 'seconds': 3, 'photo': '', 'size': 'wide', 'move': 'in'}, {'say': '', 'show': 'Scene two', 'caption': 'Open late', 'seconds': 3, 'photo': '', 'size': 'close', 'move': 'side'},
                        {'say': 'Three.', 'show': 'Scene three', 'caption': '', 'seconds': 3, 'photo': '', 'size': 'medium', 'move': 'out', 'turn': True}]}
        if style:
            j['style'] = style
        th.save_job(j)
        with open(os.path.join(th.job_dir(jid), 'log.txt'), 'ab') as f:
            r = th.run_ad_make(j, th.job_dir(jid), f)
        self.log = open(os.path.join(th.job_dir(jid), 'log.txt'), encoding='utf-8', errors='replace').read()
        self.assertEqual(r, ('done', ''), self.log[-1500:])
        out = os.path.join(th.job_dir(jid), 'result.mp4')
        if os.environ.get('KEEP'):
            shutil.copyfile(out, os.path.join(os.environ['KEEP'], (style or 'normal') + '.mp4'))
        return out

    def level(self, p, a, b, f=900):
        t = subprocess.run([FF, '-hide_banner', '-ss', str(a), '-t', str(b - a), '-i', p, '-af', 'bandpass=f=%d:w=60,volumedetect' % f, '-vn', '-f', 'null', '-'], capture_output=True, text=True).stderr
        return float(t.split('mean_volume:')[1].split('dB')[0])

    def test_film(self):
        p = self.make('cinema')
        self.assertNotIn('did not work here', self.log)
        self.assertAlmostEqual(th.media_seconds(p, io.BytesIO()), 9, delta=0.2)
        self.assertEqual(th.video_wh(p), (1080, 1920))
        self.assertIn('Golden late-afternoon', self.prompts[0]); self.assertIn('glides slowly sideways', self.prompts[3])
        under, free, hush = self.level(p, 0.5, 1.7), self.level(p, 3.6, 5), self.level(p, 5.68, 5.98)
        self.assertLess(under, free - 5, 'the music drops under the voice'); self.assertLess(hush, free - 10, 'a hush before the turn')
        self.assertGreater(self.level(p, 6.0, 6.5, 45), self.level(p, 3.6, 4.4, 45) + 15, 'the low hit at the turn')
        ys = [C.measure(FF, os.path.join(th.job_dir('a1'), 'part%d.mp4' % i))[0] for i in (1, 2, 3)]; raw = [C.measure(FF, os.path.join(th.job_dir('a1'), 's%d.mp4' % i))[0] for i in (1, 2, 3)]
        self.assertLess(max(ys) - min(ys), (max(raw) - min(raw)) * 0.95, 'the scenes are closer together than before')

    def test_words_over_a_face_move_up(self):
        self.eyes = '{"face": true, "hard": false}'; self.make('cinema')
        self.assertIn('look at the words: top', self.log); self.assertIn('overlay=0:-1190', self.log)

    def test_no_music_no_voice_and_upload_fall_back(self):
        p = self.make('cinema', music=False, voice='none'); self.assertFalse(th.has_audio(p))
        p = self.make('cinema', music=False, jid='a2'); self.assertTrue(th.has_audio(p))
        os.remove(os.path.join(self.brand, 'music.wav')) if os.path.isfile(os.path.join(self.brand, 'music.wav')) else None
        p = self.make('cinema', voice='none', jid='a3'); self.assertTrue(th.has_audio(p))

    def test_a_look_this_ffmpeg_does_not_know_still_gives_an_ad(self):
        old = C.grade; C.grade = lambda *a: 'nosuchfilter=1'
        try:
            self.make('cinema'); self.assertIn('did not work here', self.log)
        finally:
            C.grade = old

    def test_normal_ad_is_as_before(self):
        self.make()
        for w in ('vignette', 'sidechain', 'loudnorm', 'look at the words', 'fade=t=in'):
            self.assertNotIn(w, self.log)
        self.assertIn('professional commercial photography', self.prompts[0]); self.assertIn('volume=0.18', self.log)

    def test_photo_moves(self):
        for m in C.MOVES:
            subprocess.run([FF, '-y', '-v', 'error', '-f', 'lavfi', '-i', 'testsrc=s=320x640', '-vf', 'zoompan=%s:d=20:s=160x320:fps=25' % C.zoom(m, 20), '-frames:v', '20', '-f', 'null', '-'], check=True)


if __name__ == '__main__':
    unittest.main()
