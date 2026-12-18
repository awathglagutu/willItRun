"""data/settings.json: the user's extra model folders, hand-added model files and last speed-check result."""
import json
import threading
from pathlib import Path

PATH = Path(__file__).resolve().parent.parent / "data" / "settings.json"
_lock = threading.Lock()
DEFAULTS = {"folders": [], "files": [], "probe": None, "last_results": None}


def load_settings():
    with _lock:
        try:
            s = json.loads(PATH.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            s = {}
    return {**DEFAULTS, **s}


def save_settings(s):
    with _lock:
        PATH.parent.mkdir(parents=True, exist_ok=True)
        tmp = PATH.with_suffix(".tmp")
        tmp.write_text(json.dumps(s, indent=1), encoding="utf-8")
        tmp.replace(PATH)
