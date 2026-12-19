"""Match PCs and processors to the pictures in Images\\PcLaptop and Images\\Processor.

PC pictures are named after the model ("Zenbook 14 (2026).webp"). A model written with an extra note in
brackets ("Pro Essential Micro (base)") still finds "Pro Essential Micro.webp". Processor pictures are named
by family ("AMD Ryzen 5.webp"): the picture whose words all appear in the processor name, with the most
words, wins ("AMD Ryzen AI Max+ 392" -> "AMD Ryzen AI Max+"). New pictures work without code changes.
"""
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent / "Images"
PC_DIR, CPU_DIR = ROOT / "PcLaptop", ROOT / "Processor"
EXTS = (".webp", ".png", ".jpg", ".jpeg", ".avif", ".gif", ".svg")


def _files(folder):
    return [p for p in folder.glob("*") if p.suffix.lower() in EXTS] if folder.is_dir() else []


def _norm(s):
    return re.sub(r"\s+", " ", s.lower()).strip()


def _tokens(s):
    return set(t for t in re.split(r"[\s\-/]+", s.lower()) if t)


def pc_image(model, override=""):
    files = _files(PC_DIR)
    if override:
        for p in files:
            if p.name.lower() == override.lower() or p.stem.lower() == override.lower():
                return p.name
    by_stem = {_norm(p.stem): p.name for p in files}
    m = _norm(model)
    if m in by_stem:
        return by_stem[m]
    base = _norm(re.sub(r"\s*\([^)]*\)\s*$", "", model))
    if base in by_stem:
        return by_stem[base]
    for stem, name in by_stem.items():  # "Laptop 15" style partial names
        if base.startswith(stem) or stem.startswith(base):
            return name
    return None


def cpu_image(cpu):
    words = _tokens(cpu)
    best, best_n = None, 0
    for p in _files(CPU_DIR):
        t = _tokens(p.stem)
        if t and t <= words and len(t) > best_n:
            best, best_n = p.name, len(t)
    return best


def safe_path(kind, name):
    folder = PC_DIR if kind == "pc" else CPU_DIR
    p = (folder / name).resolve()
    if folder.resolve() not in p.parents or not p.is_file() or p.suffix.lower() not in EXTS:
        return None
    return p
