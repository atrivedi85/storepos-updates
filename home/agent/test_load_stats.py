"""Tests for load_stats.py (the Mac's numbers for the busy gauge), with fakes: no real psutil, ioreg or top needed.
Run: python3 -m pytest home/agent -q"""
import os, sys, types
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import load_stats as L

GIB = 1024 ** 3


def fake_psutil(cpu=37.4, total=96 * GIB, avail=27 * GIB):
    return types.SimpleNamespace(cpu_percent=lambda interval=None: cpu, virtual_memory=lambda: types.SimpleNamespace(total=total, available=avail))


def broken_psutil():
    def boom(*a, **k):
        raise RuntimeError('no')
    return types.SimpleNamespace(cpu_percent=boom, virtual_memory=boom)


def runner(table):
    return lambda cmd, timeout=2.5: next((v for k, v in table.items() if k in ' '.join(cmd)), '')


VM = 'Mach Virtual Memory Statistics: (page size of 16384 bytes)\nPages active:   1000000.\nPages wired down:  500000.\nPages occupied by compressor: 100000.\n'
IOREG = '+-o AGXAcceleratorG14X  <class AGXAcceleratorG14X>\n  | {"PerformanceStatistics" = {"Device Utilization %"=91,"Renderer Utilization %"=80}}'
TOP = 'Processes: 400\nCPU usage: 10.0% user, 5.0% sys, 85.0% idle\n'


def test_cpu_with_psutil_and_rounding():
    assert L.cpu_percent(fake_psutil(37.4)) == 37
    assert L.cpu_percent(fake_psutil(250)) == 100


def test_cpu_falls_back_to_load_average_then_top():
    assert L.cpu_percent(None, getloadavg=lambda: (6.0, 5, 4), cores=12) == 50
    assert L.cpu_percent(broken_psutil(), getloadavg=lambda: (3.0, 0, 0), cores=12) == 25

    def nolo():
        raise OSError
    assert L.cpu_percent(None, getloadavg=nolo, cores=0, runner=runner({'top': TOP})) == 15
    assert L.cpu_percent(None, getloadavg=nolo, cores=0, runner=runner({})) is None


def test_memory_with_psutil_and_with_vm_stat():
    assert L.memory_gb(fake_psutil()) == (69.0, 96.0)
    used, total = L.memory_gb(None, runner=runner({'hw.memsize': str(96 * GIB) + '\n', 'vm_stat': VM}))
    assert total == 96.0 and used == round(1600000 * 16384 / GIB, 1)
    assert L.memory_gb(None, runner=runner({})) == (None, None)
    assert L.memory_gb(broken_psutil(), runner=runner({})) == (None, None)


def test_gpu_reads_device_utilization_or_gives_none():
    assert L.gpu_percent(runner({'ioreg': IOREG})) == 91
    assert L.gpu_percent(runner({'ioreg': 'nothing useful'})) is None
    assert L.gpu_percent(runner({})) is None


def test_snapshot_is_cached_and_never_raises():
    L.reset()
    calls = []
    t = [100.0]

    def model():
        calls.append(1)
        return 'qwen3.6:27b'
    s1 = L.snapshot(model, psutil=fake_psutil(), runner=runner({'ioreg': IOREG}), now=lambda: t[0])
    assert s1 == {'cpu': 37, 'gpu': 91, 'memUsedGB': 69.0, 'memTotalGB': 96.0, 'model': 'qwen3.6:27b'}
    t[0] += 2.9
    L.snapshot(model, psutil=fake_psutil(), runner=runner({}), now=lambda: t[0])
    assert len(calls) == 1                     # still the cached one
    t[0] += 0.2
    L.snapshot(model, psutil=fake_psutil(), runner=runner({}), now=lambda: t[0])
    assert len(calls) == 2                     # 3 seconds passed: looked again


def test_everything_failing_gives_nulls_not_errors():
    L.reset()

    def bad_model():
        raise RuntimeError('ollama is down')

    def bad_run(cmd, timeout=2.5):
        raise OSError('no such command')
    s = L.snapshot(bad_model, psutil=None, runner=lambda cmd, timeout=2.5: '', now=lambda: 1.0)
    assert s['model'] is None and s['gpu'] is None and s['memUsedGB'] is None
    L.reset()
    s = L.snapshot(None, psutil=broken_psutil(), runner=lambda cmd, timeout=2.5: '', now=lambda: 1.0)
    assert set(s) == {'cpu', 'gpu', 'memUsedGB', 'memTotalGB', 'model'}
    L.reset()
