"""Real benchmarks from the app, using your SLM_Bench scripts (no copy of the benchmark logic lives here).

What one benchmark of a model does, in order:
  1. prepare_data.py   once per task: writes the exact 200 test records to SLM_Bench\\data_cache (small files)
  2. speedcheck.py     one short real request per task -> speed and memory on THIS PC (under a minute)
  3. run.py            the full quality run per task: 200 records, seed 42, the same settings as the study,
                       written to SLM_Bench\\results\\full_n200 like the original runs (skipped when that model
                       and task already have a result there)
  4. baselines.py      pii-hybrid for "Hide personal details" (model + rules, the score the app shows)
  5. build_catalogue   rebuilds data/catalogue.json: the quality table every screen reads
  6. make_tables.py    rebuilds results\\full_n200\\table.csv for the report

Each script runs in its own process (clean memory numbers, a crash cannot take the app down) with the Python
that has llama-cpp-python installed. While a benchmark runs, Windows is asked not to sleep: in the full study
one record took 7.3 hours because the laptop went to sleep.
"""
import json
import os
import queue
import re
import subprocess
import sys
import threading
import time
from pathlib import Path

from .settings import load_settings

ROOT = Path(__file__).resolve().parent.parent
TASK_BENCH = {"summarise": "summarization", "extract": "extraction", "redact": "pii"}
DATASETS = {"extraction": "data extraction/en_test.jsonl", "pii": "PII detection/english_pii_43k.jsonl",
            "summarization": "summarization/test-00000-of-00001.parquet"}
N, SEED, CTX = 200, 42, 4096
SPEED_K = 1             # speed check: requests per task (writing speed is the same for every task)
SPEED_MAX_TOKENS = 96   # speed check: stop each answer here; speed is steady long before 512 tokens
PACKAGES = {"llama_cpp": "llama-cpp-python", "numpy": "numpy", "pandas": "pandas", "pyarrow": "pyarrow",
            "rouge_score": "rouge-score", "psutil": "psutil"}
NEEDED_SCRIPTS = ("run.py", "speedcheck.py", "prepare_data.py", "baselines.py", "make_tables.py")
NO_WINDOW = 0x08000000 if os.name == "nt" else 0


class Cancelled(Exception):
    pass


# ---------------------------------------------------------------- configuration
def _find_python(bench):
    for c in (bench / ".venv" / "Scripts" / "python.exe", bench / "venv" / "Scripts" / "python.exe",
              bench.parent / ".venv" / "Scripts" / "python.exe", bench / ".venv" / "bin" / "python",
              bench / "venv" / "bin" / "python"):
        if c.is_file():
            return str(c)
    return sys.executable


def default_threads():
    try:
        import psutil
        return max(1, psutil.cpu_count(logical=False) or 4)
    except Exception:
        return 4


def config():
    """Where everything is. Override any of it in data/settings.json under "bench"."""
    s = load_settings().get("bench", {})
    bench = Path(s.get("dir") or ROOT.parent / "SLM_Bench")
    return {"bench": bench,
            "datasets": Path(s.get("datasets") or bench.parent / "SLM_Datasets"),
            "python": s.get("python") or _find_python(bench),
            "results": Path(s.get("results") or bench / "results" / "full_n200"),
            "cache": bench / "data_cache",
            "threads": int(s.get("threads") or default_threads())}


def cache_file(cfg, bench_task):
    return cfg["cache"] / f"{bench_task}.n{N}.seed{SEED}.sample.jsonl"


_check = {"t": 0, "v": None}


def check(fresh=False):
    """Can this PC run real benchmarks? Cached for a minute (it starts a Python process)."""
    if not fresh and _check["v"] and time.time() - _check["t"] < 60:
        return _check["v"]
    cfg, problems, missing = config(), [], []
    if not (cfg["bench"] / "run.py").is_file():
        problems.append(f"SLM_Bench was not found at {cfg['bench']}.")
    else:
        lost = [n for n in NEEDED_SCRIPTS if not (cfg["bench"] / n).is_file()]
        if lost:
            problems.append(f"SLM_Bench is missing {', '.join(lost)}: copy the updated benchmark scripts in.")
    try:
        code = ("import importlib.util, json; print(json.dumps([m for m in %r if importlib.util.find_spec(m) is None]))"
                % list(PACKAGES))
        out = subprocess.run([cfg["python"], "-c", code], capture_output=True, text=True, timeout=60,
                             creationflags=NO_WINDOW)
        missing = json.loads(out.stdout.strip().splitlines()[-1]) if out.returncode == 0 else list(PACKAGES)
    except Exception as e:
        problems.append(f"Could not start Python at {cfg['python']}: {e}")
        missing = list(PACKAGES)
    if missing and not problems:
        problems.append("Missing Python packages: " + ", ".join(PACKAGES[m] for m in missing) +
                        f". Install with:  \"{cfg['python']}\" -m pip install " + " ".join(PACKAGES[m] for m in missing))
    data = {}
    for t, rel in DATASETS.items():
        data[t] = "ready" if cache_file(cfg, t).is_file() else ("dataset" if (cfg["datasets"] / rel).is_file() else "missing")
    if not problems and "missing" in data.values():
        problems.append("Test data not found in " + str(cfg["datasets"]) + " for: " +
                        ", ".join(t for t, v in data.items() if v == "missing"))
    v = {"ready": not problems, "problems": problems, "python": cfg["python"], "bench_dir": str(cfg["bench"]),
         "results_dir": str(cfg["results"]), "threads": cfg["threads"], "data": data, "missing": missing}
    _check.update(t=time.time(), v=v)
    return v


# ---------------------------------------------------------------- results already on disk
def stem(path):
    return Path(path).stem


def done(cfg, model_path, task_key):
    """True if results\\full_n200 already holds a plain run of this model file and task."""
    pat = re.compile(re.escape(stem(model_path)) + r"__" + TASK_BENCH[task_key] + r"__t\d+\.summary\.json$")
    return cfg["results"].is_dir() and any(pat.match(f.name) for f in cfg["results"].iterdir())


# ---------------------------------------------------------------- running a script
def _stream(cmd, cfg, on_json, should_cancel):
    """Run a script in SLM_Bench, hand every JSON line to on_json, stop it on cancel. Returns the last lines."""
    env = {**os.environ, "PYTHONUNBUFFERED": "1", "PYTHONIOENCODING": "utf-8"}
    p = subprocess.Popen(cmd, cwd=str(cfg["bench"]), stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True,
                         encoding="utf-8", errors="replace", env=env, creationflags=NO_WINDOW)
    lines, q = [], queue.Queue()
    threading.Thread(target=lambda: ([q.put(l) for l in p.stdout], q.put(None)), daemon=True).start()
    while True:
        if should_cancel():
            p.kill()
            p.wait()
            raise Cancelled()
        try:
            line = q.get(timeout=0.3)
        except queue.Empty:
            continue
        if line is None:
            break
        line = line.rstrip()
        lines = (lines + [line])[-40:]
        if line.startswith("{"):
            try:
                on_json(json.loads(line))
            except json.JSONDecodeError:
                pass
    code = p.wait()
    if code != 0:
        tail = "\n".join(l for l in lines if not l.startswith('{"progress"'))[-1200:]
        raise RuntimeError(f"{Path(cmd[2]).name} stopped with exit code {code}.\n{tail}")
    return lines


def _log(cfg, text):
    cfg["results"].mkdir(parents=True, exist_ok=True)
    with open(cfg["results"] / "run_log.txt", "a", encoding="utf-8") as f:
        f.write(time.strftime("%a %d/%m/%Y %H:%M:%S") + " " + text + "\n")


def ensure_data(cfg, bench_task, should_cancel):
    path = cache_file(cfg, bench_task)
    if not path.is_file():
        _stream([cfg["python"], "-u", "prepare_data.py", "--task", bench_task, "--datasets", str(cfg["datasets"]),
                 "--n", str(N), "--seed", str(SEED)], cfg, lambda j: None, should_cancel)
    return path


def speed_check(cfg, model_path, task_keys, on_progress, should_cancel, k=SPEED_K, max_tokens=SPEED_MAX_TOKENS):
    benches = [TASK_BENCH[t] for t in task_keys]
    for b in benches:
        ensure_data(cfg, b, should_cancel)
    result = {}

    def on_json(j):
        if "result" in j:
            result.update(j["result"])
        elif j.get("stage") == "record":
            on_progress(j["i"], j["n"], j.get("tps"))

    _stream([cfg["python"], "-u", "speedcheck.py", "--model", str(model_path), "--tasks", ",".join(benches),
             "--k", str(k), "--max-tokens", str(max_tokens), "--threads", str(cfg["threads"]), "--ctx", str(CTX),
             "--progress"],
            cfg, on_json, should_cancel)
    back = {v: k_ for k_, v in TASK_BENCH.items()}
    return {**result, "tasks": {back[b]: v for b, v in result.get("tasks", {}).items()}}


def quality_run(cfg, model_path, task_key, on_progress, should_cancel):
    bench_task = TASK_BENCH[task_key]
    data = ensure_data(cfg, bench_task, should_cancel)
    out = {}

    def on_json(j):
        if j.get("stage") == "record":
            on_progress(j["i"], j["n"], j.get("tps"))
        elif j.get("stage") == "done":
            out["summary"] = j["summary"]

    _log(cfg, f"START {stem(model_path)} {bench_task} (Will It Run?)")
    try:
        _stream([cfg["python"], "-u", "run.py", "--task", bench_task, "--data", str(data), "--model", str(model_path),
                 "--n", str(N), "--seed", str(SEED), "--threads", str(cfg["threads"]), "--ctx", str(CTX),
                 "--out", str(cfg["results"]), "--progress"], cfg, on_json, should_cancel)
    except Cancelled:
        _log(cfg, f"END {stem(model_path)} {bench_task} cancelled")
        raise
    except Exception:
        _log(cfg, f"END {stem(model_path)} {bench_task} failed")
        raise
    _log(cfg, f"END {stem(model_path)} {bench_task} exit=0")
    if bench_task == "pii":   # the app's "Hide personal details" score is model + rules
        _stream([cfg["python"], "-u", "baselines.py", "pii-hybrid", "--data", str(data), "--results", str(cfg["results"]),
                 "--only", stem(model_path)], cfg, lambda j: None, should_cancel)
    summary = Path(out.get("summary") or "")
    return json.loads(summary.read_text(encoding="utf-8")) if summary.is_file() else None


def update_outputs(cfg):
    """Rebuild the quality table (catalogue.json) and the study table (table.csv). Returns what changed."""
    sys.path.insert(0, str(ROOT / "tools"))
    import build_catalogue
    before_path = ROOT / "data" / "catalogue.json"
    before = json.loads(before_path.read_text(encoding="utf-8")) if before_path.is_file() else {"models": []}
    cat = build_catalogue.build([cfg["results"]], before_path, quiet=True)
    old = {m["id"]: set(m["quality"]) for m in before["models"]}
    added = [m["name"] for m in cat["models"] if m["id"] not in old]
    updated = [m["name"] for m in cat["models"] if m["id"] in old and set(m["quality"]) != old[m["id"]]]
    table = None
    try:
        subprocess.run([cfg["python"], "make_tables.py", str(cfg["results"])], cwd=str(cfg["bench"]),
                       capture_output=True, text=True, timeout=300, creationflags=NO_WINDOW, check=True)
        table = str(cfg["results"] / "table.csv")
    except Exception:
        pass
    return {"models": len(cat["models"]), "added": added, "updated": updated, "table": table,
            "built": cat["built"]}


# ---------------------------------------------------------------- keep the PC awake
class KeepAwake:
    """Asks Windows not to sleep while a benchmark runs (the screen may still turn off). No-op elsewhere."""
    ES_CONTINUOUS, ES_SYSTEM_REQUIRED = 0x80000000, 0x00000001

    def __enter__(self):
        if os.name == "nt":
            try:
                import ctypes
                ctypes.windll.kernel32.SetThreadExecutionState(self.ES_CONTINUOUS | self.ES_SYSTEM_REQUIRED)
            except Exception:
                pass
        return self

    def __exit__(self, *a):
        if os.name == "nt":
            try:
                import ctypes
                ctypes.windll.kernel32.SetThreadExecutionState(self.ES_CONTINUOUS)
            except Exception:
                pass
