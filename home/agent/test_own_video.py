"""Dec 22 2026 (owner): a person adds his OWN video in Chat and says what to change. Real ffmpeg, made-up videos, a pretend chat model."""
import io, json, os, shutil, subprocess, sys, tempfile, unittest
sys.path.insert(0, os.path.dirname(__file__))
import trivedi_home as th
FF = shutil.which('ffmpeg')


@unittest.skipUnless(FF, 'needs ffmpeg')
class OwnVideo(unittest.TestCase):
    def setUp(self):
        self.t = tempfile.mkdtemp()
        self.old = {k: getattr(th, k) for k in ('job_dir', 'ad_cfg', 'edit_plan', 'media_ready', 'keep_person', 'run_cli', 'free_chat_memory', 'cli_cmd', 'job_brand_dir', 'WORK')}
        th.job_dir = lambda i: os.path.join(self.t, i)
        th.ad_cfg = lambda: {'ffmpeg': FF}
        th.media_ready = lambda: (True, '', {'imageModel': True, 'videoModel': True})
        th.free_chat_memory = lambda f: None
        th.job_brand_dir = lambda j: self.t
        self.made = []

    def tearDown(self):
        for k, v in self.old.items():
            setattr(th, k, v)
        shutil.rmtree(self.t, ignore_errors=True)

    def clip(self, secs, size='640x360', extra=(), name='a.mp4', sound=True):
        p = os.path.join(self.t, name)
        a = ['-f', 'lavfi', '-i', 'sine=frequency=440:duration=%s' % secs] if sound else []
        subprocess.run([FF, '-y', '-f', 'lavfi', '-i', 'testsrc=size=%s:rate=25:duration=%s' % (size, secs)] + a + ['-pix_fmt', 'yuv420p'] + list(extra) + [p], check=True, capture_output=True)
        return p

    def job(self, ask, src, **more):
        r, _ = th.op_media_new({'mode': 'video', 'prompt': ask, 'change': ask, 'source': True, 'editUp': True, 'who': 'sam', **more}, None)
        j = th.read_job(r['job']['id'])
        self.assertEqual(j['state'], 'new')                        # nothing starts before the video has arrived
        ext = os.path.splitext(src)[1]
        shutil.copyfile(src, os.path.join(th.job_dir(j['id']), 'source' + ext))
        n = os.path.getsize(src)
        j['files']['source'] = {'name': 'My clip' + ext, 'file': 'source' + ext, 'size': n, 'got': n}
        th.save_job(j)
        return j

    def run_edit(self, j, plan):
        seen = {}
        th.edit_plan = lambda jj, info, f: (seen.update(info), plan)[1]
        with open(os.path.join(self.t, 'log'), 'ab') as f:
            r = th.run_video_edit(j, th.job_dir(j['id']), {'videoModel': 'v', 'modelsDir': ''}, f)
        return r, seen, os.path.join(th.job_dir(j['id']), 'result.mp4')

    def secs(self, p):
        return th.media_seconds(p, io.BytesIO())

    def test_cut_his_own_video(self):
        j = self.job('cut the first 5 seconds', self.clip(12))
        self.assertEqual(j['edit']['fromKind'], 'upload')
        r, info, out = self.run_edit(j, {'type': 'quick', 'steps': [{'do': 'keep', 'from': 5, 'to': 12}], 'did': 'Cut the first 5 seconds.'})
        self.assertEqual(r[0], 'done', r)
        self.assertTrue(info['up'])
        self.assertAlmostEqual(info['secs'], 12, delta=0.3)
        self.assertAlmostEqual(self.secs(out), 7, delta=0.4)
        self.assertTrue(th.has_audio(out))
        self.assertEqual(th.read_job(j['id'])['did'], 'Cut the first 5 seconds.')

    def test_big_odd_and_silent_becomes_plain(self):
        j = self.job('faster', self.clip(4, '2562x1442', ['-c:v', 'libx264', '-preset', 'ultrafast'], 'b.mov', sound=False))
        r, _, out = self.run_edit(j, {'type': 'quick', 'steps': [{'do': 'speed', 'x': 2}], 'did': 'Twice as fast.'})
        self.assertEqual(r[0], 'done', r)
        w, h = th.video_wh(out)
        self.assertLessEqual(max(w, h), 1920)
        self.assertEqual((w % 2, h % 2), (0, 0))
        self.assertAlmostEqual(self.secs(out), 2, delta=0.3)

    def test_phone_video_is_the_right_way_up(self):
        a = self.clip(2, '640x360')
        b = os.path.join(self.t, 'rot.mov')
        subprocess.run([FF, '-y', '-display_rotation', '90', '-i', a, '-c', 'copy', b], check=True, capture_output=True)
        out = th.own_video({}, self.t, b, io.BytesIO())
        self.assertEqual(th.video_wh(out), (360, 640))

    def test_not_a_video(self):
        p = os.path.join(self.t, 'x.mp4')
        with open(p, 'wb') as f:
            f.write(b'this is not a video' * 50)
        r, _, _ = self.run_edit(self.job('make it shorter', p), {})
        self.assertEqual(r[0], 'failed')
        self.assertIn('could not be opened', r[1])

    def test_inside_change_long_video_is_explained(self):
        th.run_cli = lambda c, f: self.fail('nothing may be drawn')
        r, _, out = self.run_edit(self.job('make my shirt red', self.clip(14)), {'type': 'remake', 'change': 'make the shirt red'})
        self.assertEqual(r[0], 'failed')
        self.assertIn('up to 10 seconds', r[1])
        self.assertFalse(os.path.exists(out))

    def fake_draw(self, src):
        def cli(cmd, f):
            self.made.append(cmd)
            shutil.copyfile(src, cmd[cmd.index('--output') + 1])
            return 0
        th.run_cli = cli
        th.cli_cmd = lambda m: ['draw']

    def test_inside_change_short_video_keeps_his_sound(self):
        self.fake_draw(self.clip(5, '768x1280', name='new.mp4', sound=False))
        th.keep_person = lambda m, src, out, W, H, prompt, f, ref=None: (self.made.append((W, H, prompt)), shutil.copyfile(src, out), out)[2]
        j = self.job('make my shirt red', self.clip(5, '360x640'))
        r, _, out = self.run_edit(j, {'type': 'remake', 'change': 'make the shirt red', 'prompt': 'a man in a red shirt', 'did': 'Made the shirt red.'})
        self.assertEqual(r[0], 'done', r)
        self.assertEqual(self.made[0][:2], (768, 1280))
        self.assertIn('make the shirt red', self.made[0][2])
        self.assertTrue(th.has_audio(out))
        self.assertIn('drew this video again', th.read_job(j['id'])['did'])

    def test_inside_change_never_pretends(self):
        th.keep_person = lambda *a, **k: None
        th.run_cli = lambda c, f: self.fail('no video may be made from an unchanged picture')
        r, _, _ = self.run_edit(self.job('make my shirt red', self.clip(4)), {'type': 'remake', 'change': 'red shirt'})
        self.assertEqual(r[0], 'failed')

    def test_without_edit_flag_the_old_way(self):
        r, _ = th.op_media_new({'mode': 'video', 'prompt': 'dancing', 'source': True, 'who': 'sam'}, None)
        self.assertNotIn('edit', th.read_job(r['job']['id']))


if __name__ == '__main__':
    unittest.main()
