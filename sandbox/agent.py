#!/usr/bin/env python3
"""paradoks-sandbox agent.

GitHub Actions runner ichida ishlaydi va tunnel orqali paradoks-mcp connector'idan boshqariladi:
skrinshot, sichqoncha, klaviatura, buyruq bajarish, dastur o'rnatish va ishga tushirish.

Rejimlar (SANDBOX_MODE): linux (Xvfb + xdotool), android (adb + emulyator), windows (pyautogui).
Faqat standart kutubxona (Windows'da pyautogui+Pillow, Linux'da ixtiyoriy Pillow).
Autentifikatsiya: har bir so'rovda `x-key` sarlavhasi SANDBOX_KEY ga teng bo'lishi shart.
"""
import base64, hmac, json, os, re, shlex, shutil, stat, struct, subprocess, sys, tarfile, threading, time, urllib.parse, urllib.request, uuid, zipfile
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

KEY = os.environ.get("SANDBOX_KEY", "")
MODE = os.environ.get("SANDBOX_MODE", "linux")
PORT = int(os.environ.get("SANDBOX_PORT", "8765"))
IDLE_MIN = float(os.environ.get("SANDBOX_IDLE_MIN", "20"))
TTL_MIN = float(os.environ.get("SANDBOX_TTL_MIN", "60"))
WORK = os.path.abspath(os.environ.get("SANDBOX_WORK", os.path.join(os.path.expanduser("~"), "sandbox")))
DOWNLOADS = os.path.join(WORK, "downloads")
APPS = os.path.join(WORK, "apps")
for d in (DOWNLOADS, APPS):
    os.makedirs(d, exist_ok=True)

START = time.time()
LAST = time.time()
JOBS = {}
MAX_DOWNLOAD = 1_500_000_000
MAX_FILE_GET = 3_000_000


class ApiError(Exception):
    pass


def trunc(s, n=20000):
    s = s if isinstance(s, str) else str(s)
    return s if len(s) <= n else "...(boshi qirqildi)\n" + s[-n:]


# ───────────── buyruq va job'lar ─────────────
def base_env():
    e = os.environ.copy()
    if MODE == "linux":
        e.setdefault("DISPLAY", ":99")
    e["APPIMAGE_EXTRACT_AND_RUN"] = "1"
    for k in ("SANDBOX_KEY", "GITHUB_TOKEN", "ACTIONS_RUNTIME_TOKEN", "ACTIONS_ID_TOKEN_REQUEST_TOKEN"):
        e.pop(k, None)  # sinalayotgan ilova agent kalitini yoki Actions tokenlarini ko'rmasin
    return e


def new_job(cmd_text):
    j = {"id": uuid.uuid4().hex[:8], "cmd": cmd_text, "state": "running", "code": None, "out": [], "started": time.time()}
    JOBS[j["id"]] = j
    if len(JOBS) > 60:
        for k in sorted(JOBS, key=lambda x: JOBS[x]["started"])[:20]:
            JOBS.pop(k, None)
    return j


def jlog(j, s):
    j["out"].append(s if s.endswith("\n") else s + "\n")
    if len(j["out"]) > 4000:
        del j["out"][:1000]


def job_view(j):
    return {"job_id": j["id"], "running": j["state"] == "running", "code": j["code"], "output": trunc("".join(j["out"]))}


def wait_job(j, wait):
    end = time.time() + max(0.0, min(float(wait), 9.0))
    while j["state"] == "running" and time.time() < end:
        time.sleep(0.1)
    return job_view(j)


def start_shell_job(cmd, cwd=None, env=None):
    j = new_job(cmd if isinstance(cmd, str) else " ".join(cmd))

    def work():
        try:
            p = subprocess.Popen(cmd, shell=isinstance(cmd, str), cwd=cwd, env=env or base_env(), stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, errors="replace")
            j["pid"] = p.pid
            for line in p.stdout:
                jlog(j, line)
            j["code"] = p.wait()
        except Exception as e:  # noqa
            jlog(j, f"[agent xato] {e}")
            j["code"] = -1
        j["state"] = "done"

    threading.Thread(target=work, daemon=True).start()
    return j


def start_func_job(label, fn):
    j = new_job(label)

    def work():
        try:
            fn(j)
            j["code"] = j["code"] if j["code"] is not None else 0
        except Exception as e:  # noqa
            jlog(j, f"[xato] {e}")
            j["code"] = -1
        j["state"] = "done"

    threading.Thread(target=work, daemon=True).start()
    return j


def run_quick(args, timeout=30, input_bytes=None):
    return subprocess.run(args, env=base_env(), capture_output=True, timeout=timeout, input=input_bytes)


# ───────────── rasm yordamchilari ─────────────
def png_size(data):
    if data[:8] == b"\x89PNG\r\n\x1a\n":
        return struct.unpack(">II", data[16:24])
    return (0, 0)


def shot_payload(png_bytes, scale=1.0, fmt="png"):
    w, h = png_size(png_bytes)
    mime = "image/png"
    try:
        from PIL import Image  # noqa
        import io
        if scale != 1.0 or fmt == "jpeg":
            im = Image.open(io.BytesIO(png_bytes)).convert("RGB")
            if scale != 1.0:
                im = im.resize((max(1, int(im.width * scale)), max(1, int(im.height * scale))))
            buf = io.BytesIO()
            if fmt == "jpeg":
                im.save(buf, "JPEG", quality=80)
                mime = "image/jpeg"
            else:
                im.save(buf, "PNG", optimize=True)
            png_bytes = buf.getvalue()
    except ImportError:
        pass
    return {"mime": mime, "width": w, "height": h, "base64": base64.b64encode(png_bytes).decode()}


# ───────────── Linux (Xvfb + xdotool) ─────────────
XKEYS = {"enter": "Return", "return": "Return", "esc": "Escape", "escape": "Escape", "del": "Delete", "delete": "Delete", "backspace": "BackSpace", "tab": "Tab",
         "space": "space", "pgup": "Prior", "pageup": "Prior", "pgdn": "Next", "pagedown": "Next", "win": "super", "cmd": "super", "meta": "super",
         "ctrl": "ctrl", "control": "ctrl", "alt": "alt", "shift": "shift", "up": "Up", "down": "Down", "left": "Left", "right": "Right", "home": "Home", "end": "End", "insert": "Insert"}


def xkey(combo):
    parts = [p.strip() for p in re.split(r"\+", combo) if p.strip()]
    return "+".join(XKEYS.get(p.lower(), p) for p in parts)


class Linux:
    def screenshot(self):
        path = os.path.join(WORK, "shot.png")
        if os.path.exists(path):
            os.remove(path)
        r = run_quick(["scrot", "-o", path])
        if r.returncode != 0 or not os.path.exists(path):
            r2 = run_quick(["import", "-window", "root", path])
            if r2.returncode != 0:
                raise ApiError("skrinshot olinmadi: " + (r.stderr + r2.stderr).decode(errors="replace")[:300])
        return open(path, "rb").read()

    def xdo(self, *args):
        r = run_quick(["xdotool", *map(str, args)])
        if r.returncode != 0:
            raise ApiError("xdotool: " + r.stderr.decode(errors="replace")[:300])

    def click(self, x, y, button="left", count=1):
        b = {"left": 1, "middle": 2, "right": 3}.get(button, 1)
        self.xdo("mousemove", int(x), int(y))
        self.xdo("click", "--repeat", int(count), "--delay", 80, b)

    def move(self, x, y):
        self.xdo("mousemove", int(x), int(y))

    def drag(self, x1, y1, x2, y2):
        self.xdo("mousemove", int(x1), int(y1), "mousedown", 1, "mousemove", int(x2), int(y2), "mouseup", 1)

    def type(self, text, delay_ms=20):
        self.xdo("type", "--delay", int(delay_ms), "--", text)

    def key(self, combo):
        self.xdo("key", "--", xkey(combo))

    def scroll(self, x, y, dy):
        if x is not None and y is not None:
            self.xdo("mousemove", int(x), int(y))
        n = max(1, min(abs(int(dy)), 50))
        self.xdo("click", "--repeat", n, "--delay", 30, 5 if int(dy) > 0 else 4)

    def size(self):
        r = run_quick(["xdotool", "getdisplaygeometry"])
        w, h = (r.stdout.decode().split() + ["0", "0"])[:2]
        return int(w), int(h)


# ───────────── Android (adb) ─────────────
AKEYS = {"home": "KEYCODE_HOME", "back": "KEYCODE_BACK", "enter": "KEYCODE_ENTER", "menu": "KEYCODE_MENU", "recent": "KEYCODE_APP_SWITCH", "recents": "KEYCODE_APP_SWITCH",
         "power": "KEYCODE_POWER", "tab": "KEYCODE_TAB", "delete": "KEYCODE_DEL", "backspace": "KEYCODE_DEL", "escape": "KEYCODE_BACK", "esc": "KEYCODE_BACK", "space": "KEYCODE_SPACE",
         "volume_up": "KEYCODE_VOLUME_UP", "volume_down": "KEYCODE_VOLUME_DOWN", "up": "KEYCODE_DPAD_UP", "down": "KEYCODE_DPAD_DOWN", "left": "KEYCODE_DPAD_LEFT", "right": "KEYCODE_DPAD_RIGHT",
         "search": "KEYCODE_SEARCH", "camera": "KEYCODE_CAMERA"}


def sq(s):
    return "'" + s.replace("'", "'\\''") + "'"


class Android:
    def adb(self, *args, timeout=30, binary=False):
        r = run_quick(["adb", *map(str, args)], timeout=timeout)
        if r.returncode != 0:
            raise ApiError("adb: " + (r.stderr or r.stdout).decode(errors="replace")[:300])
        return r.stdout

    def screenshot(self):
        return self.adb("exec-out", "screencap", "-p", timeout=30)

    def click(self, x, y, button="left", count=1):
        for _ in range(max(1, int(count))):
            self.adb("shell", "input", "tap", int(x), int(y))

    def move(self, x, y):
        raise ApiError("Android'da move yo'q: click yoki drag ishlating")

    def drag(self, x1, y1, x2, y2):
        self.adb("shell", "input", "swipe", int(x1), int(y1), int(x2), int(y2), 400)

    def type(self, text, delay_ms=0):
        if not text.isascii():
            raise ApiError("Android'da `input text` faqat ASCII belgilarni qo'llaydi (emoji va kirill/lotin-o'zbek maxsus belgilari yo'q)")
        self.adb("shell", "input", "text", sq(text.replace(" ", "%s")))

    def key(self, combo):
        k = AKEYS.get(combo.strip().lower(), combo.strip())
        if not re.fullmatch(r"[A-Za-z0-9_]{1,40}", k):
            raise ApiError("key noto'g'ri")
        self.adb("shell", "input", "keyevent", k if k.startswith("KEYCODE_") else "KEYCODE_" + k.upper())

    def scroll(self, x, y, dy):
        w, h = self.size()
        cx, cy = int(x if x is not None else w / 2), int(y if y is not None else h / 2)
        d = int(h * 0.3) * (1 if int(dy) > 0 else -1)
        self.adb("shell", "input", "swipe", cx, cy + d // 2, cx, cy - d // 2, 300)

    def size(self):
        out = self.adb("shell", "wm", "size").decode()
        m = re.search(r"(\d+)x(\d+)", out)
        return (int(m.group(1)), int(m.group(2))) if m else (0, 0)


# ───────────── Windows (pyautogui) ─────────────
class Windows:
    def __init__(self):
        import pyautogui
        pyautogui.FAILSAFE = False
        pyautogui.PAUSE = 0.02
        self.pg = pyautogui

    def screenshot(self):
        import io
        buf = io.BytesIO()
        self.pg.screenshot().save(buf, "PNG")
        return buf.getvalue()

    def click(self, x, y, button="left", count=1):
        self.pg.click(int(x), int(y), clicks=int(count), interval=0.08, button=button)

    def move(self, x, y):
        self.pg.moveTo(int(x), int(y))

    def drag(self, x1, y1, x2, y2):
        self.pg.moveTo(int(x1), int(y1))
        self.pg.dragTo(int(x2), int(y2), duration=0.4, button="left")

    def type(self, text, delay_ms=20):
        if text.isascii():
            self.pg.write(text, interval=max(0, delay_ms) / 1000)
        else:  # unicode: vaqtincha clipboard orqali
            env = dict(os.environ, SBX_TEXT=text)
            subprocess.run(["powershell", "-NoProfile", "-Command", "Set-Clipboard -Value $env:SBX_TEXT"], env=env, check=True, timeout=20)
            self.pg.hotkey("ctrl", "v")

    def key(self, combo):
        names = {"enter": "enter", "return": "enter", "esc": "esc", "escape": "esc", "del": "delete", "win": "win", "cmd": "win", "meta": "win", "pgup": "pageup", "pgdn": "pagedown"}
        parts = [names.get(p.strip().lower(), p.strip().lower()) for p in combo.split("+") if p.strip()]
        self.pg.hotkey(*parts) if len(parts) > 1 else self.pg.press(parts[0])

    def scroll(self, x, y, dy):
        if x is not None and y is not None:
            self.pg.moveTo(int(x), int(y))
        self.pg.scroll(-int(dy) * 120)

    def size(self):
        s = self.pg.size()
        return int(s.width), int(s.height)


DEV = None


def device():
    global DEV
    if DEV is None:
        DEV = {"linux": Linux, "android": Android, "windows": Windows}[MODE]()
    return DEV


# ───────────── yuklab olish va o'rnatish ─────────────
def safe_name(n):
    n = re.sub(r"[^A-Za-z0-9._\- ()]", "_", os.path.basename(n or ""))[:120]
    return n or "download.bin"


def download(url, name, j):
    u = urllib.parse.urlparse(url)
    if u.scheme != "https":
        raise ApiError("url faqat https:// bo'lishi mumkin")
    req = urllib.request.Request(url, headers={"User-Agent": "paradoks-sandbox"})
    with urllib.request.urlopen(req, timeout=60) as r:
        cd = r.headers.get("content-disposition") or ""
        m = re.search(r'filename\*?=(?:UTF-8\'\')?"?([^";]+)', cd)
        fname = safe_name(name or (urllib.parse.unquote(m.group(1)) if m else os.path.basename(urllib.parse.urlparse(r.geturl()).path)))
        dest = os.path.join(DOWNLOADS, fname)
        total = 0
        with open(dest, "wb") as f:
            while True:
                chunk = r.read(1 << 20)
                if not chunk:
                    break
                total += len(chunk)
                if total > MAX_DOWNLOAD:
                    raise ApiError("fayl 1.5 GB dan katta")
                f.write(chunk)
    jlog(j, f"yuklandi: {dest} ({total} bytes)")
    return dest


def sha256_of(path):
    import hashlib
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for c in iter(lambda: f.read(1 << 20), b""):
            h.update(c)
    return h.hexdigest()


def sh_log(j, cmd, **kw):
    jlog(j, "$ " + (cmd if isinstance(cmd, str) else " ".join(cmd)))
    p = subprocess.run(cmd, shell=isinstance(cmd, str), env=base_env(), stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, errors="replace", timeout=kw.get("timeout", 900))
    jlog(j, p.stdout[-6000:])
    return p.returncode


def detect_kind(path):
    p = path.lower()
    for ext, k in ((".deb", "deb"), (".appimage", "appimage"), (".apk", "apk"), (".msi", "msi"), (".exe", "exe"), (".zip", "zip"),
                   (".tar.gz", "tar"), (".tgz", "tar"), (".tar.xz", "tar"), (".txz", "tar"), (".tar.bz2", "tar"), (".tar", "tar")):
        if p.endswith(ext):
            return k
    return "file"


def extract(path, kind, j):
    out = os.path.join(APPS, re.sub(r"\.(tar\.(gz|xz|bz2)|tgz|txz|tar|zip)$", "", os.path.basename(path), flags=re.I))
    os.makedirs(out, exist_ok=True)
    if kind == "zip":
        with zipfile.ZipFile(path) as z:
            for m in z.namelist():
                if m.startswith("/") or ".." in m.split("/"):
                    raise ApiError("zip ichida xavfli yo'l")
            z.extractall(out)
    else:
        with tarfile.open(path) as t:
            for m in t.getmembers():
                if m.name.startswith("/") or ".." in m.name.split("/"):
                    raise ApiError("tar ichida xavfli yo'l")
            t.extractall(out)
    jlog(j, f"ochildi: {out}")
    execs = []
    for root, _, files in os.walk(out):
        for fn in files:
            fp = os.path.join(root, fn)
            if os.access(fp, os.X_OK) and not fn.endswith((".so", ".dll")) and ".so." not in fn:
                execs.append(fp)
            if len(execs) >= 15:
                break
    jlog(j, "bajariladigan fayllar: " + (", ".join(execs[:15]) or "(topilmadi)"))
    return out


def install(j, p):
    dest = download(p["url"], p.get("name"), j)
    if p.get("sha256") and sha256_of(dest).lower() != str(p["sha256"]).lower():
        raise ApiError("sha256 mos kelmadi")
    kind = p.get("kind") or "auto"
    if kind == "auto":
        kind = detect_kind(dest)
    jlog(j, f"tur: {kind}")
    args = p.get("args")
    if kind == "deb":
        code = sh_log(j, ["sudo", "apt-get", "install", "-y", "-f", dest])
    elif kind == "appimage":
        os.chmod(dest, os.stat(dest).st_mode | stat.S_IEXEC)
        jlog(j, f"ishga tushirish: launch bilan cmd='{dest}' (APPIMAGE_EXTRACT_AND_RUN=1 avtomatik)")
        code = 0
    elif kind == "apk":
        code = sh_log(j, ["adb", "install", "-r", "-g", dest])
    elif kind == "msi":
        code = sh_log(j, f'msiexec /i "{dest}" {args or "/qn /norestart"}')
    elif kind == "exe":
        code = sh_log(j, f'"{dest}" {args or "/VERYSILENT /SUPPRESSMSGBOXES /NORESTART /S"}')
    elif kind in ("zip", "tar"):
        extract(dest, kind, j)
        code = 0
    else:
        if MODE != "windows":
            os.chmod(dest, os.stat(dest).st_mode | stat.S_IEXEC)
        code = 0
    j["code"] = code
    jlog(j, "tayyor" if code == 0 else f"o'rnatish buyrug'i {code} bilan tugadi")


def launch(p):
    cmd = p.get("cmd")
    if not cmd:
        raise ApiError("cmd kerak")
    log = open(os.path.join(WORK, f"app-{int(time.time())}.log"), "wb")
    kw = {"stdout": log, "stderr": subprocess.STDOUT, "env": base_env(), "cwd": p.get("cwd") or WORK}
    if MODE == "windows":
        kw["creationflags"] = 0x00000008 | 0x00000200  # DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP
    else:
        kw["start_new_session"] = True
    proc = subprocess.Popen(cmd, shell=True, **kw)
    time.sleep(min(float(p.get("wait_s", 2)), 6))
    alive = proc.poll() is None
    out = open(log.name, "rb").read()[-3000:].decode(errors="replace")
    return {"pid": proc.pid, "running": alive, "exit_code": proc.poll(), "log_tail": out}


# ───────────── marshrutlar ─────────────
def h_screenshot(p):
    d = device()
    return shot_payload(d.screenshot(), float(p.get("scale", 1)), p.get("format", "png"))


def h_click(p):
    device().click(p["x"], p["y"], p.get("button", "left"), p.get("count", 1))
    return {}


def h_move(p):
    device().move(p["x"], p["y"])
    return {}


def h_drag(p):
    device().drag(p["x1"], p["y1"], p["x2"], p["y2"])
    return {}


def h_type(p):
    device().type(str(p.get("text", "")), p.get("delay_ms", 20))
    return {}


def h_key(p):
    device().key(str(p["keys"]))
    return {}


def h_scroll(p):
    device().scroll(p.get("x"), p.get("y"), p.get("dy", 3))
    return {}


def h_exec(p):
    cmd = p.get("cmd")
    if not cmd:
        raise ApiError("cmd kerak")
    j = start_shell_job(cmd, cwd=p.get("cwd"))
    return job_view(j) if p.get("background") else wait_job(j, p.get("wait", 8))


def h_install(p):
    if not p.get("url"):
        raise ApiError("url kerak")
    j = start_func_job("install " + p["url"][:80], lambda jj: install(jj, p))
    return wait_job(j, p.get("wait", 8))


def h_job(p):
    j = JOBS.get(str(p.get("job_id")))
    if not j:
        raise ApiError("job topilmadi")
    return wait_job(j, p.get("wait", 0))


def h_launch(p):
    return launch(p)


def h_file_get(p):
    path = os.path.abspath(os.path.expanduser(str(p["path"])))
    if not os.path.isfile(path):
        raise ApiError("fayl topilmadi")
    size = os.path.getsize(path)
    if size > MAX_FILE_GET:
        raise ApiError(f"fayl katta ({size} bytes > {MAX_FILE_GET})")
    return {"size": size, "base64": base64.b64encode(open(path, "rb").read()).decode()}


def h_info(p):
    try:
        w, h = device().size()
    except Exception as e:  # noqa
        w = h = 0
    return {"os": MODE, "platform": sys.platform, "screen": {"width": w, "height": h}, "uptime_s": int(time.time() - START), "idle_limit_min": IDLE_MIN, "ttl_min": TTL_MIN,
            "left_s": int(max(0, TTL_MIN * 60 - (time.time() - START))), "work": WORK, "downloads": DOWNLOADS, "apps": APPS}


def h_shutdown(p):
    threading.Thread(target=lambda: (time.sleep(0.5), os._exit(0)), daemon=True).start()
    return {"stopping": True}


ROUTES = {"/screenshot": h_screenshot, "/click": h_click, "/move": h_move, "/drag": h_drag, "/type": h_type, "/key": h_key, "/scroll": h_scroll, "/exec": h_exec,
          "/install": h_install, "/job": h_job, "/launch": h_launch, "/file_get": h_file_get, "/info": h_info, "/shutdown": h_shutdown}


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, *a):  # so'rovlar (kalit, matn) logga yozilmaydi
        pass

    def reply(self, code, obj):
        data = json.dumps(obj).encode()
        self.send_response(code)
        self.send_header("content-type", "application/json")
        self.send_header("content-length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        if self.path == "/ping":
            return self.reply(200, {"ok": True, "pong": True})
        self.handle_api({})

    def do_POST(self):
        n = int(self.headers.get("content-length") or 0)
        if n > 40_000_000:
            return self.reply(413, {"ok": False, "error": "so'rov juda katta"})
        raw = self.rfile.read(n) if n else b"{}"
        try:
            body = json.loads(raw or b"{}")
        except Exception:
            return self.reply(400, {"ok": False, "error": "JSON noto'g'ri"})
        self.handle_api(body)

    def handle_api(self, body):
        global LAST
        given = self.headers.get("x-key", "")
        if not KEY or not hmac.compare_digest(given.encode(), KEY.encode()):
            time.sleep(0.4)
            return self.reply(401, {"ok": False, "error": "kalit noto'g'ri"})
        LAST = time.time()
        fn = ROUTES.get(self.path.split("?")[0])
        if not fn:
            return self.reply(404, {"ok": False, "error": "yo'l yo'q"})
        try:
            res = fn(body)
            return self.reply(200, {"ok": True, **res})
        except ApiError as e:
            return self.reply(400, {"ok": False, "error": str(e)})
        except KeyError as e:
            return self.reply(400, {"ok": False, "error": f"parametr yetishmayapti: {e}"})
        except subprocess.TimeoutExpired:
            return self.reply(504, {"ok": False, "error": "vaqt tugadi"})
        except Exception as e:  # noqa
            return self.reply(500, {"ok": False, "error": f"{type(e).__name__}: {e}"})


def watchdog():
    while True:
        time.sleep(5)
        if time.time() - LAST > IDLE_MIN * 60:
            print(f"[agent] {IDLE_MIN} daqiqa harakatsiz: to'xtayapti", flush=True)
            os._exit(0)
        if time.time() - START > TTL_MIN * 60:
            print(f"[agent] umumiy vaqt ({TTL_MIN} daqiqa) tugadi: to'xtayapti", flush=True)
            os._exit(0)


def main():
    if len(KEY) < 16:
        print("SANDBOX_KEY yo'q yoki juda qisqa", file=sys.stderr)
        sys.exit(2)
    threading.Thread(target=watchdog, daemon=True).start()
    srv = ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    print(f"[agent] {MODE} agent 127.0.0.1:{PORT} da tayyor", flush=True)
    srv.serve_forever()


if __name__ == "__main__":
    main()
