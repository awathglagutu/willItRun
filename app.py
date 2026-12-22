"""Will It Run? local server.  Start:  python app.py   (or double-click start.bat)

Serves the interface at http://127.0.0.1:<port> and a small JSON API. Listens on this computer only.
Needs Python 3.9+ and psutil (pip install psutil). Works offline; with internet the page also loads its web fonts.
"""
import json
import subprocess
import sys
import threading
import time
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlparse

from willitrun import analysis, bench, buy, hardware, images, jobs, library, predict, models

ROOT = Path(__file__).resolve().parent
WEB = ROOT / "web"
TYPES = {".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
         ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".json": "application/json"}

IMG_TYPES = {".webp": "image/webp", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg",
             ".avif": "image/avif", ".gif": "image/gif", ".svg": "image/svg+xml"}

_hw_cache = {"t": 0, "v": None}


def get_hardware(fresh=False):
    if fresh or not _hw_cache["v"] or time.time() - _hw_cache["t"] > 30:
        _hw_cache.update(t=time.time(), v=hardware.detect())
    return _hw_cache["v"]


def catalogue():
    return analysis.load_json("catalogue.json")


def native_picker(kind):
    """Open the system's file or folder dialog in a helper process (Tk must own its own main thread)."""
    code = ("import tkinter as tk; from tkinter import filedialog as fd; r=tk.Tk(); r.withdraw(); "
            "r.attributes('-topmost', True); ")
    code += ("print(fd.askopenfilename(title='Choose a GGUF model file', "
             "filetypes=[('GGUF model', '*.gguf'), ('All files', '*.*')]) or '')" if kind == "file"
             else "print(fd.askdirectory(title='Choose a folder with GGUF models') or '')")
    try:
        out = subprocess.run([sys.executable, "-c", code], capture_output=True, text=True, timeout=600)
        return out.stdout.strip() or None
    except Exception:
        return None


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def send_json(self, obj, code=200):
        body = json.dumps(obj).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def body(self):
        n = int(self.headers.get("Content-Length") or 0)
        return json.loads(self.rfile.read(n) or b"{}") if n else {}

    def do_GET(self):
        u = urlparse(self.path)
        q = {k: v[0] for k, v in parse_qs(u.query).items()}
        try:
            if u.path == "/api/hardware":
                hw = get_hardware(q.get("fresh") == "1")
                prof = predict.machine_profile(hw, catalogue(), library.load_settings().get("probe"))
                return self.send_json({**hw, "profile": prof})
            if u.path == "/api/catalogue":
                return self.send_json(catalogue())
            if u.path == "/api/library":
                return self.send_json(library.scan(catalogue()))
            if u.path == "/api/estimate":
                cat, hw = catalogue(), get_hardware()
                ids = [x for x in q.get("ids", "").split(",") if x]
                lib = {m["id"]: m for m in library.scan(cat)["models"]}
                chosen = [lib[i] for i in ids if i in lib and not lib[i].get("error")]
                keys = [k for k in q.get("tasks", "").split(",") if k in cat["tasks"]]
                steps = jobs.plan(chosen, q.get("mode", "speed"), keys, hw, cat)
                return self.send_json({"seconds": sum(s["est"] for s in steps),
                                       "quality_runs": sum(s["kind"] == "quality" for s in steps),
                                       "real": bench.check()["ready"]})
            if u.path == "/api/bench/status":
                return self.send_json(bench.check(q.get("fresh") == "1"))
            if u.path == "/api/test/status":
                return self.send_json(jobs.status())
            if u.path == "/api/results":
                cat = catalogue()
                tasks = [k for k in q.get("tasks", ",".join(cat["tasks"])).split(",") if k]
                return self.send_json(analysis.build(get_hardware(), cat, library.scan(cat)["models"], tasks))
            if u.path == "/api/buy":
                cat, hw = catalogue(), get_hardware()
                prof = predict.machine_profile(hw, cat, library.load_settings().get("probe"))
                own = {**prof, "ram_gb": hw.get("ram_gb") or 8} if q.get("own", "1") == "1" else None
                tasks = [t for t in q.get("tasks", q.get("task", "summarise")).split(",") if t]
                ids = [i for i in q.get("models", "").split(",") if i]
                chosen = models.by_ids(models.pool(cat, library.scan(cat)["models"]), ids) if ids else None
                return self.send_json(buy.recommend(tasks, int(q.get("budget", 4500)), q.get("kind", "laptop"),
                                                    q.get("other") == "1", cat, own, chosen, q.get("prefer", "speed")))
            if u.path == "/api/models":
                cat = catalogue()
                inf = models.info()
                return self.send_json({
                    "tasks": [{"key": k, "label": t["label"], "metric": t["metric"], "threshold": t["threshold"]}
                              for k, t in cat["tasks"].items()],
                    "models": models.pool(cat, library.scan(cat)["models"]),
                    "reference_label": inf.get("reference_label"), "reference_note": inf.get("reference_note"),
                    "os_reserve_gb": buy.OS_RESERVE_GB,
                    "pcs": [{"id": p["id"], "name": f"{p['brand']} {p['model']}".strip(), "kind": p["kind"], "platform": p["platform"], "ram_gb": p["ram_gb"],
                             "price_rm": p["price_rm"]} for p in buy.load_pcs()]})
            if u.path.startswith("/images/"):
                parts = u.path.split("/", 3)
                f = images.safe_path(parts[2], unquote(parts[3])) if len(parts) == 4 else None
                if not f:
                    return self.send_json({"error": "not found"}, 404)
                data = f.read_bytes()
                self.send_response(200)
                self.send_header("Content-Type", IMG_TYPES.get(f.suffix.lower(), "application/octet-stream"))
                self.send_header("Cache-Control", "max-age=3600")
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)
                return
            return self.static(u.path)
        except Exception as e:  # keep the app alive and show the reason in the interface
            return self.send_json({"error": str(e)}, 500)

    def do_POST(self):
        u = urlparse(self.path)
        try:
            b = self.body()
            if u.path == "/api/library/add":
                path = b.get("path") or (native_picker("file") if b.get("browse") else None)
                if not path:
                    return self.send_json({"cancelled": True})
                return self.send_json({"added": library.add_file(path)})
            if u.path == "/api/library/remove":
                library.remove_file(b["path"])
                return self.send_json({"ok": True})
            if u.path == "/api/folders/add":
                path = b.get("path") or (native_picker("folder") if b.get("browse") else None)
                if not path:
                    return self.send_json({"cancelled": True})
                return self.send_json({"added": library.add_folder(path)})
            if u.path == "/api/folders/remove":
                library.remove_folder(b["path"])
                return self.send_json({"ok": True})
            if u.path == "/api/test/start":
                cat = catalogue()
                lib = {m["id"]: m for m in library.scan(cat)["models"]}
                models = [lib[i] for i in b.get("ids", []) if i in lib and not lib[i].get("error")]
                if not models:
                    return self.send_json({"error": "Pick at least one model."}, 400)
                tasks = [k for k in b.get("tasks", []) if k in cat["tasks"]] or list(cat["tasks"])
                return self.send_json(jobs.start(models, b.get("mode", "speed"), tasks, get_hardware(), cat))
            if u.path == "/api/bench/update":
                return self.send_json(bench.update_outputs(bench.config()))
            if u.path == "/api/test/cancel":
                jobs.cancel()
                return self.send_json({"ok": True})
            return self.send_json({"error": "not found"}, 404)
        except ValueError as e:
            return self.send_json({"error": str(e)}, 400)
        except Exception as e:
            return self.send_json({"error": str(e)}, 500)

    def static(self, path):
        rel = "index.html" if path in ("", "/") else path.lstrip("/")
        f = (WEB / rel).resolve()
        if WEB.resolve() not in f.parents or not f.is_file():
            f = WEB / "index.html"
        data = f.read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", TYPES.get(f.suffix, "application/octet-stream"))
        self.send_header("Cache-Control", "no-cache")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)


def main():
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8765
    for p in range(port, port + 20):
        try:
            srv = ThreadingHTTPServer(("127.0.0.1", p), Handler)
            break
        except OSError:
            continue
    else:
        raise SystemExit("No free port found.")
    url = f"http://127.0.0.1:{srv.server_address[1]}"
    print(f"Will It Run? is running at {url}  (press Ctrl+C to stop)")
    if "--no-browser" not in sys.argv:
        threading.Timer(0.8, lambda: webbrowser.open(url)).start()
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        print("\nStopped.")


if __name__ == "__main__":
    main()
