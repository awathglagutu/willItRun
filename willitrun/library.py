"""The "My models" library: GGUF files found on this PC, plus ones the user adds by hand.

Scans common model folders (llama.cpp, LM Studio, Ollama, a models folder in your home) and any folder
the user adds. Each file's GGUF header is read for metadata; files are matched to the catalogue by name
or exact size, so models already benchmarked show their quality straight away.
"""
import hashlib
import json
import os
import re
from pathlib import Path

from . import gguf_reader
from .settings import load_settings, save_settings  # noqa: F401

HOME = Path.home()
MAX_DEPTH = 5


def default_folders():
    env = os.environ.get("OLLAMA_MODELS")
    return [
        {"path": r"C:\llama.cpp\models", "kind": "llama.cpp"},
        {"path": str(HOME / ".lmstudio" / "models"), "kind": "LM Studio"},
        {"path": str(HOME / ".cache" / "lm-studio" / "models"), "kind": "LM Studio"},
        {"path": env or str(HOME / ".ollama" / "models"), "kind": "Ollama"},
        {"path": str(HOME / "models"), "kind": "Folder"},
    ]


def model_id(path):
    return hashlib.sha1(str(Path(path).resolve()).lower().encode()).hexdigest()[:12]


def norm(name):
    return re.sub(r"[^a-z0-9]", "", name.lower().replace("gguf", ""))


_meta_cache = {}


def _meta(path):
    st = os.stat(path)
    key = (str(path), st.st_size, st.st_mtime)
    if key not in _meta_cache:
        try:
            _meta_cache[key] = gguf_reader.read_metadata(path)
        except Exception as e:  # damaged or unsupported file: still listed, with the reason
            _meta_cache[key] = {"error": str(e), "file_bytes": st.st_size}
    return _meta_cache[key]


def _walk_gguf(root):
    root = Path(root)
    if not root.is_dir():
        return
    base = len(root.parts)
    for d, dirs, files in os.walk(root):
        if len(Path(d).parts) - base >= MAX_DEPTH:
            dirs[:] = []
        dirs[:] = [x for x in dirs if not x.startswith(".") or x in (".cache",)]
        for f in files:
            if f.lower().endswith(".gguf") and "mmproj" not in f.lower():
                yield Path(d) / f


def _ollama(root):
    """Ollama keeps GGUF files as blobs/sha256-...; the manifests say which blob is which model."""
    root = Path(root)
    man = root / "manifests"
    if not man.is_dir():
        return
    for f in man.rglob("*"):
        if not f.is_file():
            continue
        try:
            data = json.loads(f.read_text(encoding="utf-8"))
        except Exception:
            continue
        for layer in data.get("layers", []):
            if layer.get("mediaType") == "application/vnd.ollama.image.model":
                blob = root / "blobs" / layer["digest"].replace(":", "-")
                if blob.is_file():
                    parts = f.relative_to(man).parts
                    yield blob, f"{parts[-2]}:{parts[-1]}" if len(parts) >= 2 else parts[-1]


def _match(file_name, size_bytes, catalogue):
    n = norm(Path(file_name).stem)
    for m in catalogue["models"]:
        if n in m["match"] or (m.get("file_mb") and abs(m["file_mb"] * 2**20 - size_bytes) < 2**20):
            return m["id"]
    return None


def _entry(path, label, folder_kind, catalogue, added=False):
    meta = _meta(path)
    size = meta.get("file_bytes") or os.path.getsize(path)
    cat_id = _match(Path(path).name, size, catalogue)
    cat = next((m for m in catalogue["models"] if m["id"] == cat_id), None)
    if cat:
        name = cat["name"]
    elif meta.get("name"):
        name = meta["name"] + (f" {meta['size_label']}" if meta.get("size_label") and meta["size_label"].lower() not in meta["name"].lower() else "")
    else:
        name = label
    return {"id": model_id(path), "path": str(path), "file": label, "name": name, "folder_kind": folder_kind,
            "added_by_hand": added, "size_mb": round(size / 2**20, 1), "quant": meta.get("quant") or (cat or {}).get("quant"),
            "params_b": meta.get("params_b") or (cat or {}).get("params_b"), "architecture": meta.get("architecture"),
            "kv_cache_mb_4k": meta.get("kv_cache_mb_4k"), "context_length": meta.get("context_length"),
            "catalogue_id": cat_id, "in_catalogue": bool(cat_id), "error": meta.get("error")}


def scan(catalogue):
    s = load_settings()
    folders = default_folders() + [{"path": p, "kind": "Folder"} for p in s.get("folders", [])]
    seen, models, folder_info = set(), [], []
    for f in folders:
        count = 0
        if f["kind"] == "Ollama":
            for blob, label in _ollama(f["path"]) or []:
                if blob not in seen:
                    seen.add(blob)
                    models.append(_entry(blob, label, "Ollama", catalogue))
                    count += 1
        else:
            for p in _walk_gguf(f["path"]) or []:
                key = p.resolve()
                if key not in seen:
                    seen.add(key)
                    models.append(_entry(p, p.name, f["kind"], catalogue))
                    count += 1
        folder_info.append({"path": f["path"], "kind": f["kind"], "exists": Path(f["path"]).is_dir(), "count": count,
                            "removable": f["path"] in s.get("folders", [])})
    for p in s.get("files", []):
        if Path(p).is_file() and Path(p).resolve() not in seen:
            seen.add(Path(p).resolve())
            models.append(_entry(Path(p), Path(p).name, "Added", catalogue, added=True))
    models.sort(key=lambda m: (not m["in_catalogue"], m["size_mb"]))
    return {"folders": folder_info, "models": models}


def add_file(path):
    p = Path(path).expanduser()
    if not p.is_file():
        raise ValueError("That file does not exist.")
    if not gguf_reader.is_gguf(p):
        raise ValueError("That is not a GGUF model file. Only .gguf files can be tested.")
    s = load_settings()
    if str(p) not in s["files"]:
        s["files"].append(str(p))
        save_settings(s)
    return str(p)


def remove_file(path):
    s = load_settings()
    s["files"] = [f for f in s["files"] if f != path]
    save_settings(s)


def add_folder(path):
    p = Path(path).expanduser()
    if not p.is_dir():
        raise ValueError("That folder does not exist.")
    s = load_settings()
    if str(p) not in s["folders"]:
        s["folders"].append(str(p))
        save_settings(s)
    return str(p)


def remove_folder(path):
    s = load_settings()
    s["folders"] = [f for f in s["folders"] if f != path]
    save_settings(s)
