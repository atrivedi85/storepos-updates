"""Runs the real app on an Android emulator against the real Restaurant Desk server with its made-up sample cafe (Blue Harbor), and takes pictures.
Used by .github/workflows/android-restaurant.yml.   python3 emulator_test.py <app.apk> <fakepc.apk> <restaurant folder> <output folder>
The PINs below are the sample cafe's own, printed by restaurant/scripts/docs/demo-server.cjs."""
import os, re, signal, subprocess, sys, time, traceback, urllib.request
import xml.etree.ElementTree as ET

APK, FAKE, REST, OUT = sys.argv[1:5]
PKG = 'com.trivedipos.restaurant.tablet'
os.makedirs(OUT, exist_ok=True)
results, server, fake, shots = [], None, None, 0

def adb(*a, raw=False, timeout=60):
    r = subprocess.run(['adb', *a], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=timeout)
    return r.stdout if raw else r.stdout.decode('utf-8', 'replace')
def sh(c): return adb('shell', c)

def check(what, ok, extra=''):
    results.append((bool(ok), what)); print(('PASS  ' if ok else 'FAIL  ') + what + (('   ' + extra) if extra and not ok else ''), flush=True)
    return ok

def shot(name):
    global shots
    shots += 1
    png = subprocess.run(['adb', 'exec-out', 'screencap', '-p'], stdout=subprocess.PIPE, timeout=60).stdout
    with open(f'{OUT}/{shots:02d}-{name}.png', 'wb') as f: f.write(png)

def nodes():
    for _ in range(6):
        t = adb('exec-out', 'uiautomator', 'dump', '/dev/tty')
        i, j = t.find('<?xml'), t.rfind('</hierarchy>')
        if i >= 0 and j > 0:
            try: ns = [n.attrib for n in ET.fromstring(t[i:j + 12]).iter('node')]   # plain dicts
            except ET.ParseError: ns = []
            slow = next((n for n in ns if "isn't responding" in (n.get('text') or '')), None)
            if slow is None and ns: return ns
            if slow is not None:   # the slow emulator's own home screen: put its message away. Ours would be a real fault.
                if 'Restaurant Desk' in slow.get('text'): check('the app always responds', False)
                w = next((n for n in ns if n.get('text') in ('Close app', 'Wait')), None)
                if w is not None: sh('input tap %d %d' % middle(w))
        time.sleep(1)
    return []
def label(n): return (n.get('text') or '') + '\n' + (n.get('content-desc') or '')
def screen_text(): return '\n'.join(label(n) for n in nodes())
def find(pat, ns=None):
    for n in (nodes() if ns is None else ns):
        if any(re.search(pat, s) for s in label(n).split('\n') if s): return n
    return None
def wait(pat, secs=30):
    end = time.time() + secs
    while time.time() < end:
        n = find(pat)
        if n is not None: return n
        time.sleep(0.7)
    return None
def middle(n):
    a, b, c, d = map(int, re.findall(r'\d+', n.get('bounds'))); return (a + c) // 2, (b + d) // 2
def tap(pat, secs=20):
    n = wait(pat, secs)
    if n is None: check(f'found "{pat}" to tap', False, screen_text()[:600].replace('\n', ' | ')); return False
    sh('input tap %d %d' % middle(n)); time.sleep(0.8); return True

def size():
    p = subprocess.run(['adb', 'exec-out', 'screencap', '-p'], stdout=subprocess.PIPE).stdout
    return int.from_bytes(p[16:20], 'big'), int.from_bytes(p[20:24], 'big')
def turn(way):
    sh('settings put system accelerometer_rotation 0')
    for r in (0, 1):
        sh(f'settings put system user_rotation {r}'); time.sleep(2.5)
        w, h = size()
        if (w > h) == (way == 'landscape'): return
    check('could turn to ' + way, False)

def healthy(port):
    try: return b'Restaurant Desk' in urllib.request.urlopen(f'http://127.0.0.1:{port}/api/health', timeout=2).read()
    except Exception: return False
def start_server(first=3001):
    global server
    log = open(f'{OUT}/server.log', 'ab')
    server = subprocess.Popen(['node', 'scripts/docs/demo-server.cjs'], cwd=REST, stdout=log, stderr=log, env={**os.environ, 'PORT': str(first), 'KDS_PORT': str(first + 1), 'SERVER_APP_PORT': str(first + 2)})
    for _ in range(90):
        if healthy(first + 2) and healthy(first + 1): return
        time.sleep(1)
    raise Exception('the sample server did not start')
def stop_server():
    server.terminate()
    try: server.wait(15)
    except subprocess.TimeoutExpired: server.kill(); server.wait()

def launch(): sh(f'am start -W -n {PKG}/.MainActivity'); time.sleep(1)
def sign_in(who, pin):
    """The sample cafe's PIN sign-in: tap the person, tap the numbers, Sign in."""
    if not tap(who, 40): return
    for d in pin: tap(f'^{d}$')
    b = [n for n in nodes() if re.search(r'^(Sign in|Log ?in|Unlock|Continue)$', label(n).strip().split('\n')[-1].strip(), re.I) and n.get('class', '').endswith('Button')]
    if b: sh('input tap %d %d' % middle(b[-1]))
    else: sh('input keyevent 66')
    time.sleep(4)
def hold_corner(): sh('input swipe 40 40 41 41 3400'); time.sleep(1)

def main():
    global fake
    start_server()
    print(adb('install', '-r', APK, timeout=180)); print(adb('install', '-r', FAKE, timeout=180))
    print(sh('dumpsys package com.google.android.webview | grep versionName'))
    print(sh(f'dumpsys package {PKG} | grep -A12 "requested permissions"'))
    sh('settings put global hide_error_dialogs 1'); sh('settings put secure immersive_mode_confirmations confirmed'); sh('settings put secure show_ime_with_hard_keyboard 1')
    sh('am wait-for-broadcast-idle'); time.sleep(20); nodes()
    turn('portrait'); nodes()

    # 1. first start: nothing is announced on the emulator's network
    launch(); check('first start asks for the PC', wait('Find the restaurant PC')); check('the keyboard does not jump up by itself', 'mInputShown=true' not in sh('dumpsys input_method')); shot('find-searching')
    check('says what to check when nothing is found', wait('No restaurant PC found', 30)); shot('find-nothing-found')
    e = next((n for n in nodes() if n.get('class', '').endswith('EditText')), None)
    sh('input tap %d %d' % middle(e)); time.sleep(1.5); sh('input text 8.8.8.8'); shot('find-keyboard'); sh('input keyevent 66')
    check('a public address is refused', wait('not on your own Wi-Fi', 8)); shot('find-public-refused')
    for _ in range(8): sh('input keyevent 67')
    sh('input text 10.0.2.2'); sh('input keyevent 66')

    # 2. what is this tablet for
    check('the typed PC is checked and accepted', wait('What is this tablet for', 25)); shot('role-portrait')
    turn('landscape'); shot('role-landscape')
    tap('^Server tablet, ')
    check('the order pad opens', wait(SERVER_NAME, 60)); time.sleep(3); shot('server-signin-landscape'); turn('portrait'); shot('server-signin-portrait')
    sign_in(SERVER_NAME, '4567')
    ok = check('signed in as the sample server', wait(SIGNED_IN, 25), screen_text()[:500].replace('\n', ' | ')); shot('server-portrait'); turn('landscape'); time.sleep(1); shot('server-landscape')

    tap('^T1\\b'); tap('Butter Croissant'); time.sleep(1.5)
    check('an order is started (not sent)', wait('3\\.75', 10) and wait('Send to kitchen', 10)); shot('server-order-started')

    # 3. the PC goes silent (frozen, like a cut network cable), then comes back
    server.send_signal(signal.SIGSTOP)
    check('PC silent: "Cannot reach" is shown', wait('Cannot reach the restaurant PC', 60)); shot('lost-landscape'); turn('portrait'); shot('lost-portrait')
    tap('^Settings$'); check('settings open from "Cannot reach"', wait('Tablet settings')); shot('lost-settings'); tap('^Close$')
    server.send_signal(signal.SIGCONT)
    check('comes back by itself, still signed in', wait_gone('Cannot reach|Tablet settings', 60) and wait(SIGNED_IN, 20)); time.sleep(2); shot('server-back')
    check('the order that was not sent is still there', find('Send to kitchen') is not None and find('No items|cart is empty') is None)

    # 4. app closed and opened again
    sh(f'am force-stop {PKG}'); time.sleep(1); launch()
    check('next start goes straight to the order pad, still signed in', wait(SIGNED_IN, 60)); shot('server-next-start')

    # 5. the back button asks, the top left corner opens settings
    sh('input keyevent 4'); check('Back asks before leaving', wait('Leave Restaurant Desk', 10)); shot('leave'); tap('^Stay$')
    hold_corner(); check('holding the top left corner opens settings', wait('Tablet settings', 10)); shot('settings')
    tap('Change to Kitchen screen')
    check('the kitchen screen opens', wait(CHEF_NAME, 60)); time.sleep(2); shot('kitchen-signin-portrait')
    sign_in(CHEF_NAME, '5678'); time.sleep(3)
    check('signed in to the kitchen', wait(COOKING, 20)); shot('kitchen-portrait'); turn('landscape'); time.sleep(2); shot('kitchen-landscape')

    # 6. Restaurant Desk is closed on the PC and opened again
    stop_server()
    check('PC program closed: "Cannot reach" is shown', wait('Cannot reach the restaurant PC', 60)); shot('kitchen-lost-landscape')
    start_server(); check('kitchen comes back by itself', wait_gone('Cannot reach', 60)); time.sleep(4); shot('kitchen-back-landscape')

    # 7. the PC gets a new address and new ports: the app must find it by its announcement
    stop_server(); wait('Cannot reach the restaurant PC', 60)
    start_server(5001)
    fake = subprocess.Popen(['adb', 'shell', 'am instrument -w -e from 4001,4002,4003 -e to 5001,5002,5003 com.trivedipos.fakepc/.FakePc'])
    check('new address: found by the PC\'s announcement, reconnected by itself', wait_gone('Cannot reach', 120)); time.sleep(6); shot('kitchen-new-address')
    hold_corner(); n = wait('Restaurant PC: ', 10); check('the new address is saved', n is not None and '10.0.2.2' not in re.split(r'\s', label(n).split('Restaurant PC: ')[1])[0:1], n is not None and label(n)); shot('settings-new-address')
    tap('^Change PC$'); check('the search lists the PC by name and address', wait('^Restaurant Desk, (10|192)\\.', 30)); shot('find-found')
    tap('^Restaurant Desk, '); tap('^Server tablet, ')
    check('order pad opens on the found PC', wait(SERVER_NAME, 60)); shot('server-found-pc')

def wait_gone(pat, secs):
    end = time.time() + secs
    while time.time() < end:
        ns = nodes()
        if ns and find(pat, ns) is None and find('Opening the|Connecting to', ns) is None: return True
        time.sleep(1)
    return False

SERVER_NAME = 'Sam Rivera'; CHEF_NAME = 'Chef Kenji'; SIGNED_IN = 'Available|Open order'; COOKING = 'Waiting|Preparing'
try: main()
except Exception: traceback.print_exc(); check('the test ran to the end', False, ''); 
finally:
    try: shot('last')
    except Exception: pass
    log = adb('logcat', '-d', '-v', 'time')
    keep = [l for l in log.splitlines() if re.search(r'trivedipos|FakePc|AndroidRuntime|chromium|WebViewFactory|cr_', l)]
    open(f'{OUT}/logcat-trimmed.txt', 'w').write('\n'.join(keep[-3000:]))
    check('the app never crashed', not re.search(r'FATAL EXCEPTION.*\n.*Process: ' + re.escape(PKG), log))
    open(f'{OUT}/results.txt', 'w').write('\n'.join(('PASS  ' if o else 'FAIL  ') + w for o, w in results) + '\n')
    for p in (fake, server):
        try: p.kill()
        except Exception: pass
bad = [w for o, w in results if not o]
print(f'{len(results) - len(bad)} of {len(results)} checks passed'); sys.exit(1 if bad else 0)
