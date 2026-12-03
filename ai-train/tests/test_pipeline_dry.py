"""Runs the whole practice pipeline (make data -> tiny training on the CPU -> exam with pretend answers).
Skipped when torch is not installed. Run from the repo root."""
import os, subprocess, sys, tempfile, unittest, importlib.util

AI = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


@unittest.skipUnless(importlib.util.find_spec("torch") and importlib.util.find_spec("transformers") and importlib.util.find_spec("peft"), "torch/transformers/peft not installed")
class PipelineDry(unittest.TestCase):
    def test_run_all_dry_run(self):
        tmp = tempfile.mkdtemp(prefix="aitrain-dry-")
        env = dict(os.environ, AITRAIN_DATA=tmp + "/data", AITRAIN_OUT=tmp + "/out", LDAI_HOME=tmp + "/home", PYTHONUTF8="1")
        os.makedirs(tmp + "/home")
        r = subprocess.run([sys.executable, os.path.join(AI, "run_all.py"), "--dry-run"], env=env, capture_output=True, text=True, timeout=900)
        self.assertEqual(r.returncode, 0, r.stdout[-2000:] + r.stderr[-2000:])
        self.assertTrue(os.path.exists(tmp + "/out/dry-run/report.txt"))
        self.assertTrue(os.path.exists(tmp + "/out/dry-run/report.json"))
        self.assertFalse(os.path.exists(tmp + "/home/config.json"), "a dry run must never change the real config")


if __name__ == "__main__":
    unittest.main()
