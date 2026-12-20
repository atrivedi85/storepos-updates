"""How busy is the Mac? (Dec 19 2026) A light, cached snapshot for the "Mac: Busy" gauge on trivedipos.com/ai.

Everything here is best effort: any problem gives None for that number, never an error, and nothing waits long.
Numbers: processor % (psutil, else load average / cores, else `top`), memory used / total GB (psutil, else vm_stat + sysctl),
graphics % (Apple Silicon: `ioreg -r -d 1 -w 0 -c IOAccelerator`, "Device Utilization %"; None when the Mac does not say), model loaded now.
"""
import os, re, subprocess, threading, time

TTL = 3.0                                    # seconds a snapshot is kept
_LOCK = threading.Lock()
_CACHE = {'at': 0.0, 'val': None}


_BIN = {'sysctl': '/usr/sbin/sysctl', 'ioreg': '/usr/sbin/ioreg', 'vm_stat': '/usr/bin/vm_stat', 'top': '/usr/bin/top'}   # the program is started by launchd with a short PATH (no /usr/sbin): use full paths


def _run(cmd, timeout=2.5):
    try:
        full = _BIN.get(cmd[0])
        if full and os.path.exists(full):
            cmd = [full] + list(cmd[1:])
        return subprocess.run(cmd, capture_output=True, text=True, timeout=timeout).stdout or ''
    except Exception:
        return ''


def _pct(v):
    try:
        v = float(v)
    except Exception:
        return None
    if v != v or v < 0:
        return None
    return int(round(min(100.0, v)))


def cpu_percent(psutil=None, getloadavg=None, cores=None, runner=_run):
    try:
        if psutil is not None:
            return _pct(psutil.cpu_percent(interval=None))
    except Exception:
        pass
    try:
        la = (getloadavg or os.getloadavg)()[0]
        n = cores or os.cpu_count() or 0
        if n:
            return _pct(la / n * 100)
    except Exception:
        pass
    m = re.search(r'CPU usage:.*?([\d.]+)%\s*idle', runner(['top', '-l', '1', '-n', '0']))
    return _pct(100 - float(m.group(1))) if m else None


def memory_gb(psutil=None, runner=_run):
    """(used GB, total GB) or (None, None)."""
    try:
        if psutil is not None:
            m = psutil.virtual_memory()
            return round((m.total - m.available) / 1024 ** 3, 1), round(m.total / 1024 ** 3, 1)
    except Exception:
        pass
    try:
        total = int(runner(['sysctl', '-n', 'hw.memsize']).strip())
        vm = runner(['vm_stat'])
        ps = re.search(r'page size of (\d+) bytes', vm)
        page = int(ps.group(1)) if ps else 16384

        def pages(name):
            m = re.search(name + r':\s+(\d+)', vm)
            return int(m.group(1)) if m else 0
        used = (pages('Pages active') + pages('Pages wired down') + pages('Pages occupied by compressor')) * page
        if total > 0 and used > 0:
            return round(min(used, total) / 1024 ** 3, 1), round(total / 1024 ** 3, 1)
    except Exception:
        pass
    return None, None


def gpu_percent(runner=_run):
    m = re.search(r'"Device Utilization %"\s*=\s*(\d+)', runner(['ioreg', '-r', '-d', '1', '-w', '0', '-c', 'IOAccelerator']))
    return _pct(m.group(1)) if m else None


def snapshot(model_fn=None, psutil='auto', runner=_run, ttl=TTL, now=time.time):
    """The Mac's numbers, cached for `ttl` seconds. Never raises."""
    with _LOCK:
        if _CACHE['val'] is not None and now() - _CACHE['at'] < ttl:
            return dict(_CACHE['val'])
    if psutil == 'auto':
        try:
            import psutil as _p
            psutil = _p
        except Exception:
            psutil = None
    used, total = memory_gb(psutil, runner)
    try:
        model = model_fn() if model_fn else None
    except Exception:
        model = None
    val = {'cpu': cpu_percent(psutil, runner=runner), 'gpu': gpu_percent(runner), 'memUsedGB': used, 'memTotalGB': total, 'model': model}
    with _LOCK:
        _CACHE['at'], _CACHE['val'] = now(), val
    return dict(val)


def reset():
    with _LOCK:
        _CACHE['at'], _CACHE['val'] = 0.0, None
