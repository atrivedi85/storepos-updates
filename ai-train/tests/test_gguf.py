"""Tests for packing a model into GGUF files for Ollama. No network, no GPU, no real llama.cpp (a tiny stand-in folder is made here).
Run:  python3 -m unittest discover -s ai-train/tests -v      (from the repo root)
"""
import argparse
import os
import stat
import sys
import tempfile
import unittest
import zipfile
from unittest import mock

HERE = os.path.dirname(os.path.abspath(__file__))
AI = os.path.dirname(HERE)
sys.path.insert(0, AI)
TMP = tempfile.mkdtemp(prefix="aitrain-gguf-")
os.environ.setdefault("AITRAIN_DATA", os.path.join(TMP, "data"))
os.environ.setdefault("AITRAIN_OUT", os.path.join(TMP, "out"))
import common  # noqa: E402
import get_llamacpp as gl  # noqa: E402
import ollama_tools as ot  # noqa: E402
import train  # noqa: E402

FAKE_CONV = '''import os, sys, json
a = sys.argv[1:]
rec = {"args": a, "cwd": os.getcwd(), "utf8": os.environ.get("PYTHONUTF8"), "offline": os.environ.get("HF_HUB_OFFLINE"), "nolocal": os.environ.get("NO_LOCAL_GGUF")}
with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "calls.jsonl"), "a") as f:
    f.write(json.dumps(rec) + "\\n")
if os.environ.get("FAKE_CONV_FAIL"):
    print("\\x1b[31mERROR: boom in converter\\x1b[0m")
    sys.exit(3)
out = a[a.index("--outfile") + 1]
with open(out, "wb") as f:
    f.write(b"x" * 2048)
'''
FAKE_QUANT = '''#!/bin/sh
echo "$@" >> "$(dirname "$0")/qcalls.txt"
[ -n "$FAKE_QUANT_FAIL" ] && { echo quant broke; exit 5; }
printf 'y%.0s' $(seq 1 1024) > "$2"
'''


def make_fake_llamacpp(root, quant=True):
    os.makedirs(root, exist_ok=True)
    with open(os.path.join(root, "convert_hf_to_gguf.py"), "w") as f:
        f.write(FAKE_CONV)
    if quant:
        q = os.path.join(root, "llama-quantize")
        with open(q, "w") as f:
            f.write(FAKE_QUANT)
        os.chmod(q, os.stat(q).st_mode | stat.S_IXUSR)
    return root


def calls(root):
    import json
    p = os.path.join(root, "calls.jsonl")
    return [json.loads(l) for l in open(p)] if os.path.exists(p) else []


class Modelfile(unittest.TestCase):
    def test_gguf_only(self):
        t = ot.modelfile_text("./model.gguf", "", [])
        self.assertEqual(t, "FROM ./model.gguf\n")

    def test_gguf_and_projector(self):
        t = ot.modelfile_text("./model.gguf", "", [], projector="./mmproj.gguf")
        self.assertEqual(t.splitlines()[:2], ["FROM ./model.gguf", "FROM ./mmproj.gguf"])

    def test_template_and_stops_and_triple_quotes(self):
        t = ot.modelfile_text("./m.gguf", 'a """b""" c', [("stop", '"<|im_end|>"')])
        self.assertIn('TEMPLATE """a \\"\\"\\"b\\"\\"\\" c"""', t)
        self.assertIn('PARAMETER stop "<|im_end|>"', t)

    def test_safetensors_folder_unchanged(self):
        t = ot.modelfile_text("./merged", "T", [("stop", '"x"'), ("temperature", "0.7")])
        self.assertEqual(t, 'FROM ./merged\nTEMPLATE """T"""\nPARAMETER stop "x"\nPARAMETER temperature 0.7\n')

    def test_chatml_template_content(self):
        self.assertIn("<|im_start|>assistant", ot.CHATML_TEMPLATE)
        self.assertEqual(ot.CHATML_STOPS, ["<|im_start|>", "<|im_end|>"])
        self.assertNotIn('"""', ot.CHATML_TEMPLATE)


class CreateModel(unittest.TestCase):
    def setUp(self):
        self.work = os.path.join(tempfile.mkdtemp(prefix="aitrain create "), "skill")
        os.makedirs(os.path.join(self.work, "gguf"))
        self.runs = []
        p = mock.patch.object(ot, "run_cli", lambda args, timeout=7200, cwd=None: self.runs.append((args, cwd)) or "")
        p.start()
        self.addCleanup(p.stop)

    def test_gguf_no_quantize_runs_in_work_dir(self):
        m = os.path.join(self.work, "gguf", "model-q4_k_m.gguf")
        pr = os.path.join(self.work, "gguf", "mmproj-f16.gguf")
        with mock.patch.object(ot, "show", side_effect=AssertionError("base model must not be read")):
            path = ot.create_model("http://x", "n:1", m, "qwen2.5:7b", self.work, quantize="q4_K_M", projector=pr, template=ot.CHATML_TEMPLATE, stops=ot.CHATML_STOPS)
        args, cwd = self.runs[0]
        self.assertEqual(args, ["create", "n:1", "-f", "Modelfile"])
        self.assertEqual(cwd, self.work)
        text = open(path, encoding="utf-8").read()
        self.assertTrue(text.startswith("FROM ./gguf/model-q4_k_m.gguf\nFROM ./gguf/mmproj-f16.gguf\nTEMPLATE "))
        self.assertIn('PARAMETER stop "<|im_start|>"', text)
        self.assertIn('PARAMETER stop "<|im_end|>"', text)
        self.assertNotIn("RENDERER", text)

    def test_folder_keeps_old_behaviour(self):
        merged = os.path.join(self.work, "merged")
        with mock.patch.object(ot, "show", return_value={"template": "TT", "parameters": 'stop   "<|im_end|>"'}):
            path = ot.create_model("http://x", "n:1", merged, "qwen2.5:7b", self.work, quantize="q4_K_M")
        self.assertEqual(self.runs[0][0], ["create", "n:1", "-f", "Modelfile", "--quantize", "q4_K_M"])
        self.assertEqual(open(path, encoding="utf-8").read(), 'FROM ./merged\nTEMPLATE """TT"""\nPARAMETER stop "<|im_end|>"\n')

    def test_version(self):
        with mock.patch.object(ot, "_req", return_value={"version": "0.40.19"}):
            self.assertEqual(ot.ollama_version("u"), (0, 40, 19))
        with mock.patch.object(ot, "_req", return_value={"version": "0.5.0-rc1"}):
            self.assertEqual(ot.ollama_version("u"), (0, 5, 0))
        with mock.patch.object(ot, "_req", side_effect=ot.OllamaError("down")):
            self.assertEqual(ot.ollama_version("u"), ())


@unittest.skipIf(os.name == "nt", "the stand-in quantizer is a shell script")
class Export(unittest.TestCase):
    def setUp(self):
        base = tempfile.mkdtemp(prefix="aitrain export ")          # a folder name WITH SPACES on purpose
        self.root = base
        self.llama = os.path.join(base, "llama.cpp")
        self.merged = os.path.join(base, "out dir", "merged")
        self.out = os.path.join(base, "out dir", "gguf")
        os.makedirs(self.merged)
        self.env = mock.patch.dict(os.environ, {"LLAMA_CPP_DIR": self.llama, "NO_LOCAL_GGUF": "1"})
        self.env.start()
        self.addCleanup(self.env.stop)
        for n, v in (("MIN_FINISHED_BYTES", 1000), ):
            p = mock.patch.object(ot, n, v)
            p.start()
            self.addCleanup(p.stop)
        p = mock.patch.object(ot.shutil, "disk_usage", lambda p: mock.Mock(free=500 * 2 ** 30))
        p.start()
        self.addCleanup(p.stop)
        self.said = []

    def run_export(self, **kw):
        return ot.export_gguf_llamacpp(self.merged, self.out, say=self.said.append, **kw)

    def test_none_without_converter(self):
        os.makedirs(self.llama)
        self.assertIsNone(self.run_export())

    def test_q4_route(self):
        make_fake_llamacpp(self.llama)
        r = self.run_export()
        self.assertEqual(r["quant"], "Q4_K_M")
        self.assertEqual(r["model"], os.path.join(self.out, "model-q4_k_m.gguf"))
        self.assertEqual(r["projector"], "")
        self.assertTrue(os.path.getsize(r["model"]) >= 1000)
        self.assertFalse(os.path.exists(os.path.join(self.out, "model-f16.gguf")))
        self.assertEqual([f for f in os.listdir(self.out) if f.endswith(".part")], [])
        c = calls(self.llama)
        self.assertEqual(len(c), 1)
        self.assertEqual(c[0]["args"][0], self.merged)
        self.assertEqual(c[0]["args"][1:3], ["--outtype", "f16"])
        self.assertEqual(c[0]["cwd"], os.path.realpath(self.llama))
        self.assertEqual((c[0]["utf8"], c[0]["offline"], c[0]["nolocal"]), ("1", "1", None))
        self.assertIn("Q4_K_M", open(os.path.join(self.llama, "qcalls.txt")).read())
        self.assertTrue(os.path.exists(os.path.join(self.out, "convert.log")))

    def test_fallback_q8_when_quantizer_missing(self):
        make_fake_llamacpp(self.llama, quant=False)
        r = self.run_export()
        self.assertEqual(r["quant"], "Q8_0")
        self.assertTrue(r["model"].endswith("model-q8_0.gguf"))
        self.assertEqual(calls(self.llama)[0]["args"][1:3], ["--outtype", "q8_0"])
        self.assertTrue(any("Q8_0" in m for m in self.said))

    def test_fallback_q8_when_quantizer_fails(self):
        make_fake_llamacpp(self.llama)
        with mock.patch.dict(os.environ, {"FAKE_QUANT_FAIL": "1"}):
            r = self.run_export()
        self.assertEqual(r["quant"], "Q8_0")
        self.assertEqual([c["args"][2] for c in calls(self.llama)], ["f16", "q8_0"])
        self.assertFalse(os.path.exists(os.path.join(self.out, "model-f16.gguf")))

    def test_vision_makes_projector(self):
        make_fake_llamacpp(self.llama)
        r = self.run_export(vision=True)
        self.assertEqual(r["projector"], os.path.join(self.out, "mmproj-f16.gguf"))
        last = calls(self.llama)[-1]["args"]
        self.assertIn("--mmproj", last)
        self.assertEqual(last[last.index("--outtype") + 1], "f16")

    def test_reuse_finished_files(self):
        make_fake_llamacpp(self.llama)
        os.makedirs(self.out)
        for n in ("model-q4_k_m.gguf", "mmproj-f16.gguf"):
            open(os.path.join(self.out, n), "wb").write(b"z" * 5000)
        r = self.run_export(vision=True)
        self.assertEqual(r["quant"], "Q4_K_M")
        self.assertEqual(calls(self.llama), [])

    def test_small_leftover_is_not_reused(self):
        make_fake_llamacpp(self.llama)
        os.makedirs(self.out)
        open(os.path.join(self.out, "model-q4_k_m.gguf"), "wb").write(b"z" * 10)
        r = self.run_export()
        self.assertGreaterEqual(os.path.getsize(r["model"]), 1000)
        self.assertEqual(len(calls(self.llama)), 1)

    def test_converter_failure_plain_error_with_log_tail(self):
        make_fake_llamacpp(self.llama)
        with mock.patch.dict(os.environ, {"FAKE_CONV_FAIL": "1"}):
            with self.assertRaises(ot.OllamaError) as cm:
                self.run_export()
        msg = str(cm.exception)
        self.assertIn("boom in converter", msg)
        self.assertNotIn("\x1b", msg)
        self.assertNotIn("\n", msg)
        self.assertEqual([f for f in os.listdir(self.out) if f.endswith(".part") or f.endswith(".gguf")], [])

    def test_low_disk_goes_to_q8(self):
        make_fake_llamacpp(self.llama)
        with mock.patch.object(ot.shutil, "disk_usage", lambda p: mock.Mock(free=15 * 2 ** 30)):
            r = self.run_export()
        self.assertEqual(r["quant"], "Q8_0")
        self.assertEqual(open(os.path.join(self.llama, "qcalls.txt")).read() if os.path.exists(os.path.join(self.llama, "qcalls.txt")) else "", "")

    def test_very_low_disk_raises(self):
        make_fake_llamacpp(self.llama)
        with mock.patch.object(ot.shutil, "disk_usage", lambda p: mock.Mock(free=4 * 2 ** 30)):
            with self.assertRaises(ot.OllamaError) as cm:
                self.run_export()
        self.assertIn("4.0 GB is free", str(cm.exception))
        self.assertEqual(calls(self.llama), [])

    def test_find_llamacpp_looks_in_bin(self):
        make_fake_llamacpp(self.llama, quant=False)
        os.makedirs(os.path.join(self.llama, "bin"))
        q = os.path.join(self.llama, "bin", "llama-quantize")
        open(q, "w").write("x")
        self.assertEqual(ot.find_llamacpp()["quant"], q)


def make_zip(path, names):
    with zipfile.ZipFile(path, "w") as z:
        for n in names:
            z.writestr(n, "data of " + n)
    return path


class GetLlamaCpp(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.mkdtemp(prefix="aitrain get ")
        self.target = os.path.join(self.tmp, "llama.cpp")

    def test_urls(self):
        self.assertEqual(gl.tools_url("b12734"), "https://github.com/ggml-org/llama.cpp/releases/download/b12734/llama-b12734-bin-win-cpu-x64.zip")
        self.assertEqual(gl.source_url("b12734"), "https://github.com/ggml-org/llama.cpp/archive/refs/tags/b12734.zip")
        self.assertEqual(gl.LLAMA_CPP_TAG, os.environ.get("LLAMA_CPP_TAG") or "b12734")

    def test_unzip_strips_top_and_keeps_only_wanted(self):
        z = make_zip(os.path.join(self.tmp, "s.zip"), ["llama.cpp-b1/convert_hf_to_gguf.py", "llama.cpp-b1/conversion/qwen.py", "llama.cpp-b1/gguf-py/gguf/__init__.py",
                                                       "llama.cpp-b1/LICENSE", "llama.cpp-b1/ggml/src/big.c", "llama.cpp-b1/README.md"])
        gl.safe_unzip(z, self.target, keep=gl.wanted_source, strip_top=True)
        got = sorted(os.path.relpath(os.path.join(d, f), self.target).replace(os.sep, "/") for d, _, fs in os.walk(self.target) for f in fs)
        self.assertEqual(got, ["LICENSE", "conversion/qwen.py", "convert_hf_to_gguf.py", "gguf-py/gguf/__init__.py"])

    def test_unzip_tools_without_top_folder_kept_as_is(self):
        z = make_zip(os.path.join(self.tmp, "t.zip"), ["llama-quantize.exe", "ggml.dll"])
        gl.safe_unzip(z, os.path.join(self.target, "bin"), strip_top=True)
        self.assertTrue(os.path.exists(os.path.join(self.target, "bin", "llama-quantize.exe")))

    def test_unsafe_names_rejected(self):
        for bad in ("../evil.txt", "top/../../evil.txt", "/abs/evil.txt", "C:/evil.txt", "top\\..\\..\\evil.txt"):
            z = make_zip(os.path.join(self.tmp, "bad.zip"), ["top/ok.txt", bad])
            with self.assertRaises(ValueError, msg=bad):
                gl.safe_unzip(z, self.target, strip_top=True)
        self.assertFalse(os.path.exists(os.path.join(self.tmp, "evil.txt")))

    def fake_download(self):
        src = make_zip(os.path.join(self.tmp, "src.zip"), ["llama.cpp-b9/convert_hf_to_gguf.py", "llama.cpp-b9/gguf-py/gguf/__init__.py", "llama.cpp-b9/conversion/a.py", "llama.cpp-b9/LICENSE"])
        tools = make_zip(os.path.join(self.tmp, "tools.zip"), ["llama-b9-bin/llama-quantize.exe", "llama-b9-bin/ggml.dll"])
        urls = []

        def dl(url, dest, label):
            urls.append(url)
            import shutil
            shutil.copy(tools if "bin-win" in url else src, dest)
        return dl, urls

    def test_fetch_and_idempotent(self):
        dl, urls = self.fake_download()
        with mock.patch.object(gl, "check_imports", return_value=[]), mock.patch.object(gl, "self_check", return_value=(True, "ok")):
            self.assertEqual(gl.fetch(self.target, "b9", download_fn=dl, windows=True), 0)
            self.assertEqual(urls, [gl.tools_url("b9"), gl.source_url("b9")])
            self.assertTrue(os.path.exists(os.path.join(self.target, "bin", "llama-quantize.exe")))
            self.assertTrue(os.path.exists(os.path.join(self.target, "convert_hf_to_gguf.py")))
            self.assertEqual(open(os.path.join(self.target, ".tag")).read().strip(), "b9")
            self.assertFalse(os.path.exists(os.path.join(self.target, "_download")))
            if os.name == "nt":
                self.assertEqual(gl.fetch(self.target, "b9", download_fn=lambda *a: self.fail("no download expected"), windows=True), 0)
            self.assertFalse(gl.is_complete(self.target, "b10"))

    def test_fetch_failure_writes_no_tag_and_returns_1(self):
        def dl(url, dest, label):
            raise OSError("no internet")
        self.assertEqual(gl.fetch(self.target, "b9", download_fn=dl, windows=False), 1)
        self.assertFalse(os.path.exists(os.path.join(self.target, ".tag")))

    def test_converter_unusable_writes_no_tag(self):
        dl, _ = self.fake_download()
        with mock.patch.object(gl, "check_imports", return_value=[]), mock.patch.object(gl, "self_check", return_value=(False, "missing")):
            self.assertEqual(gl.fetch(self.target, "b9", download_fn=dl, windows=False), 1)
        self.assertFalse(os.path.exists(os.path.join(self.target, ".tag")))


class MakeOllamaModel(unittest.TestCase):
    def setUp(self):
        self.out = tempfile.mkdtemp(prefix="aitrain mk ")
        self.merged = os.path.join(self.out, "ledger", "merged")
        os.makedirs(self.merged)
        self.created = []
        self.args = argparse.Namespace(export="auto", keep_merged=False)
        for target, repl in (("create_model", lambda *a, **k: self.created.append((a, k))), ("ollama_version", lambda url: self.ver)):
            p = mock.patch.object(ot, target, repl)
            p.start()
            self.addCleanup(p.stop)
        p = mock.patch.object(train, "say", lambda m="", quiet=False: None)
        p.start()
        self.addCleanup(p.stop)
        self.ver = (0, 40, 19)

    def test_gguf_route_incl_vision(self):
        for skill, vision in (("ledger", False), ("id", True)):
            seen = {}

            def fake_export(merged, out_dir, vision=False, say=None):
                seen["vision"] = vision
                os.makedirs(out_dir, exist_ok=True)
                open(os.path.join(out_dir, "x"), "w").write("1")
                return {"model": os.path.join(out_dir, "model-q4_k_m.gguf"), "projector": os.path.join(out_dir, "mmproj-f16.gguf") if vision else "", "quant": "Q4_K_M"}
            with mock.patch.object(ot, "export_gguf_llamacpp", fake_export):
                name = train.make_ollama_model(skill, self.merged, self.out, self.args)
            a, k = self.created[-1]
            self.assertEqual(seen["vision"], vision)
            self.assertTrue(name.startswith(common.SKILL_INFO[skill]["model"] + ":"))
            self.assertTrue(a[2].endswith("model-q4_k_m.gguf"))
            self.assertEqual(bool(k["projector"]), vision)
            self.assertEqual(k["template"], ot.CHATML_TEMPLATE)
            self.assertEqual(k["stops"], ot.CHATML_STOPS)
            self.assertNotIn("quantize", k)
            self.assertFalse(os.path.exists(os.path.join(self.out, skill, "gguf")))      # cleaned up

    def test_keep_merged_keeps_gguf(self):
        self.args.keep_merged = True

        def fake_export(merged, out_dir, vision=False, say=None):
            os.makedirs(out_dir, exist_ok=True)
            return {"model": os.path.join(out_dir, "m.gguf"), "projector": "", "quant": "Q8_0"}
        with mock.patch.object(ot, "export_gguf_llamacpp", fake_export):
            train.make_ollama_model("ledger", self.merged, self.out, self.args)
        self.assertTrue(os.path.isdir(os.path.join(self.out, "ledger", "gguf")))

    def test_no_tools_new_ollama_gives_hint(self):
        with mock.patch.object(ot, "export_gguf_llamacpp", lambda *a, **k: None):
            with self.assertRaises(ot.OllamaError) as cm:
                train.make_ollama_model("hotel", self.merged, self.out, self.args)
        self.assertIn("Get AI tools.cmd", str(cm.exception))
        self.assertEqual(self.created, [])

    def test_no_tools_old_ollama_uses_old_route(self):
        self.ver = (0, 9, 0)
        with mock.patch.object(ot, "export_gguf_llamacpp", lambda *a, **k: None):
            train.make_ollama_model("hotel", self.merged, self.out, self.args)
        a, k = self.created[0]
        self.assertEqual(a[2], self.merged)
        self.assertEqual(k["quantize"], "q4_K_M")

    def test_unreadable_version_and_old_route_fails_gives_hint(self):
        self.ver = ()
        with mock.patch.object(ot, "export_gguf_llamacpp", lambda *a, **k: None), mock.patch.object(ot, "create_model", side_effect=ot.OllamaError("bad arch")):
            with self.assertRaises(ot.OllamaError) as cm:
                train.make_ollama_model("hotel", self.merged, self.out, self.args)
        self.assertIn("Get AI tools.cmd", str(cm.exception))


if __name__ == "__main__":
    unittest.main()
