"""The test queue: one model at a time, with progress the interface polls.

FYP 1 prototype: the test is SIMULATED. It walks through the same steps a real test would (load the model,
speed check per task, optional quality check) and produces numbers from the prediction rules with small
random variation. Results are stored with "simulated": true and the interface labels them that way.

To make it real (FYP 2), replace the simulated steps in _run() with calls into SLM_Bench, one model per process like run.py:
  - speed check: common.load_model(path, 4096, threads) inside common.PeakRSS(), then for each task
    3 x common.generate(llm, <task module>.messages(sample_text), max_tokens=128) and take the median tps/ttft.
  - quality check: run.py --task <task> --model <path> --n 30 --seed 42, then read its summary.json.
Everything else (results screen, catalogue, predictions) stays the same.
"""
import random
import statistics
import threading
import time

from . import analysis, predict
from .settings import load_settings, save_settings

_lock = threading.Lock()
_job = None


def status():
    with _lock:
        return dict(_job) if _job else {"state": "idle"}


def cancel():
    with _lock:
        if _job and _job["state"] == "running":
            _job["cancel"] = True


def start(models, mode, task_keys, hw, catalogue):
    global _job
    with _lock:
        if _job and _job["state"] == "running":
            raise ValueError("A test is already running.")
    tasks = {k: catalogue["tasks"][k] for k in task_keys}
    profile = predict.machine_profile(hw, catalogue, None)
    steps = []
    for m in models:
        steps.append({"model": m["id"], "label": f"Loading {m['name']}", "kind": "load", "secs": 1.2})
        for k, t in tasks.items():
            steps.append({"model": m["id"], "task": k, "label": f"Speed check: {t['label']}",
                          "kind": "speed", "secs": 0.9})
            if mode == "quality" and not m.get("in_catalogue"):
                steps.append({"model": m["id"], "task": k, "label": f"Quality check: {t['label']} (30 samples)",
                              "kind": "quality", "secs": 1.6})
    real = sum(predict.estimate_test_seconds(m["size_mb"], profile, tasks.values(), mode) for m in models)
    job = {"state": "running", "mode": mode, "tasks": task_keys, "steps": [{"label": s["label"], "model": s["model"]} for s in steps],
           "step": 0, "pct": 0.0, "live_tps": None, "tps_history": [], "cancel": False,
           "models": [{"id": m["id"], "name": m["name"]} for m in models], "real_estimate_s": real,
           "started": time.time(), "simulated": True}
    with _lock:
        _job = job
    threading.Thread(target=_run, args=(job, steps, models, tasks, profile, mode, catalogue), daemon=True).start()
    return status()


def _run(job, steps, models, tasks, profile, mode, catalogue):
    total = sum(s["secs"] for s in steps)
    done = 0.0
    by_id = {m["id"]: m for m in models}
    results = {m["id"]: {"speed": {}, "quality": {}} for m in models}
    for i, st in enumerate(steps):
        job["step"] = i
        m = by_id[st["model"]]
        t_end = time.time() + st["secs"]
        while time.time() < t_end:
            if job["cancel"]:
                job["state"] = "cancelled"
                return
            time.sleep(0.1)
            frac = 1 - (t_end - time.time()) / st["secs"]
            job["pct"] = round(100 * (done + st["secs"] * max(0, min(1, frac))) / total, 1)
            if st["kind"] != "load":
                tps = profile["decode_gbps"] / predict.size_gb(m["size_mb"]) * random.uniform(0.9, 1.08)
                job["live_tps"] = round(tps, 1)
                job["tps_history"] = (job["tps_history"] + [round(tps, 1)])[-60:]
        done += st["secs"]
        if st["kind"] == "speed":
            sp = predict.speed(m["size_mb"], profile, tasks[st["task"]])
            k = random.uniform(0.94, 1.05)
            results[m["id"]]["speed"][st["task"]] = {
                "decode_tps": round(sp["decode_tps"] * k, 1), "prefill_tps": round(sp["prefill_tps"] * k, 1),
                "ttft_s": round(sp["ttft_s"] / k, 1), "job_s": round(sp["job_s"] / k, 1)}
        elif st["kind"] == "quality":
            q = analysis.simulated_quality(st["task"], m.get("params_b"), catalogue)
            results[m["id"]]["quality"][st["task"]] = round(q * random.uniform(0.95, 1.05), 3) if q else None
        elif st["kind"] == "load":
            need = predict.ram_need_gb(m["size_mb"], m.get("kv_cache_mb_4k"))
            results[m["id"]]["peak_ram_gb"] = round(need * random.uniform(0.92, 1.0), 2)

    bw = [v["decode_tps"] * predict.size_gb(by_id[mid]["size_mb"]) for mid, r in results.items() for v in r["speed"].values()]
    pf = [v["prefill_tps"] * predict.size_gb(by_id[mid]["size_mb"]) for mid, r in results.items() for v in r["speed"].values()]
    s = load_settings()
    if bw:
        s["probe"] = {"decode_gbps": round(statistics.median(bw), 1), "prefill_gbps": round(statistics.median(pf), 1),
                      "source": "simulated", "time": time.strftime("%Y-%m-%d %H:%M")}
    s["last_results"] = {"time": time.strftime("%Y-%m-%d %H:%M"), "mode": mode, "tasks": list(tasks),
                         "simulated": True, "models": results}
    save_settings(s)
    job["pct"] = 100.0
    job["step"] = len(steps)
    job["state"] = "done"
