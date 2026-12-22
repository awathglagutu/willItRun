"""The test queue: one model at a time, with progress the interface polls.

Real mode (SLM_Bench and llama-cpp-python found, see bench.check()): every step runs your benchmark scripts
(bench.py explains the steps). Afterwards the quality table (data/catalogue.json) and SLM_Bench's table.csv are
rebuilt, so new models show their measured quality on every screen, including Help me buy.

Simulated mode (the scripts or packages are missing): the same steps with numbers from the prediction rules,
labelled "Simulated test" everywhere, so the interface can still be shown without a real setup.
"""
import random
import statistics
import threading
import time

from . import analysis, bench, predict
from .settings import load_settings, save_settings

_lock = threading.Lock()
_job = None


def status():
    with _lock:
        if not _job:
            return {"state": "idle"}
        return {k: v for k, v in _job.items() if not k.startswith("_")}


def cancel():
    with _lock:
        if _job and _job["state"] == "running":
            _job["_cancel"] = True


def _in_catalogue(m, task, catalogue):
    cat = next((c for c in catalogue["models"] if c["id"] == m.get("catalogue_id")), None)
    return bool(cat and task in cat["quality"])


def plan(models, mode, task_keys, hw, catalogue, real=None):
    """Steps with an estimated duration each (used for the progress bar and the time estimate)."""
    real = bench.check()["ready"] if real is None else real
    cfg = bench.config() if real else None
    tasks = {k: catalogue["tasks"][k] for k in task_keys}
    profile = predict.machine_profile(hw, catalogue, load_settings().get("probe"))
    steps = []
    for m in models:
        steps.append({"model": m["id"], "kind": "speed", "label": f"Speed check · {m['name']}",
                      "est": predict.estimate_test_seconds(m["size_mb"], profile, tasks.values(), "speed",
                                                           k=bench.SPEED_K, max_tokens=bench.SPEED_MAX_TOKENS)})
        if mode != "quality":
            continue
        for k, t in tasks.items():
            if _in_catalogue(m, k, catalogue) or (real and bench.done(cfg, m["path"], k)):
                continue
            sp = predict.speed(m["size_mb"], profile, t)
            steps.append({"model": m["id"], "task": k, "kind": "quality",
                          "label": f"Quality check · {t['label']} · {m['name']}",
                          "est": round(10 + 4 * predict.size_gb(m["size_mb"]) + bench.N * sp["job_s"])})
    return steps


def start(models, mode, task_keys, hw, catalogue):
    global _job
    with _lock:
        if _job and _job["state"] == "running":
            raise ValueError("A test is already running.")
    chk = bench.check(fresh=True)
    real = chk["ready"]
    steps = plan(models, mode, task_keys, hw, catalogue, real)
    job = {"state": "running", "real": real, "simulated": not real, "problems": chk["problems"], "mode": mode,
           "tasks": task_keys, "steps": [{k: s.get(k) for k in ("label", "model", "kind", "task")} for s in steps],
           "step": 0, "pct": 0.0, "live_tps": None, "tps_history": [], "record": None, "eta_s": None,
           "models": [{"id": m["id"], "name": m["name"]} for m in models], "errors": [], "outputs": None,
           "real_estimate_s": sum(s["est"] for s in steps), "started": time.time(), "_cancel": False}
    with _lock:
        _job = job
    target = _run_real if real else _run_simulated
    threading.Thread(target=target, args=(job, steps, models, task_keys, hw, catalogue), daemon=True).start()
    return status()


def _set_progress(job, steps, i, frac):
    total = sum(s["est"] for s in steps) or 1
    done = sum(s["est"] for s in steps[:i]) + steps[i]["est"] * max(0.0, min(1.0, frac))
    job["pct"] = round(100 * done / total, 1)
    el = time.time() - job["started"]
    job["eta_s"] = round(el * (100 - job["pct"]) / job["pct"]) if job["pct"] >= 1 and el > 20 else None


def _save(results, task_keys, mode, simulated, models):
    by_id = {m["id"]: m for m in models}
    bw = [v["decode_tps"] * predict.size_gb(by_id[mid]["size_mb"]) for mid, r in results.items()
          for v in r["speed"].values() if v.get("decode_tps")]
    pf = [v["prefill_tps"] * predict.size_gb(by_id[mid]["size_mb"]) for mid, r in results.items()
          for v in r["speed"].values() if v.get("prefill_tps")]
    s = load_settings()
    if bw:
        s["probe"] = {"decode_gbps": round(statistics.median(bw), 1),
                      "prefill_gbps": round(statistics.median(pf), 1) if pf else s.get("probe", {}).get("prefill_gbps"),
                      "source": "simulated" if simulated else "measured", "time": time.strftime("%Y-%m-%d %H:%M")}
    s["last_results"] = {"time": time.strftime("%Y-%m-%d %H:%M"), "mode": mode, "tasks": list(task_keys),
                         "simulated": simulated, "models": results}
    save_settings(s)


# ---------------------------------------------------------------- real benchmark
def _run_real(job, steps, models, task_keys, hw, catalogue):
    cfg = bench.config()
    by_id = {m["id"]: m for m in models}
    results = {m["id"]: {"speed": {}, "quality": {}} for m in models}
    cancelled = lambda: job["_cancel"]
    with bench.KeepAwake():
        for i, st in enumerate(steps):
            job["step"], job["record"] = i, None
            _set_progress(job, steps, i, 0)
            m = by_id[st["model"]]

            def on_progress(k, n, tps, i=i):
                job["record"] = {"i": k, "n": n}
                _set_progress(job, steps, i, k / n if n else 0)
                if tps:
                    job["live_tps"] = round(tps, 1)
                    job["tps_history"] = (job["tps_history"] + [round(tps, 1)])[-60:]

            try:
                if st["kind"] == "speed":
                    r = bench.speed_check(cfg, m["path"], task_keys, on_progress, cancelled)
                    for k, v in r.get("tasks", {}).items():
                        if not (v.get("decode_tps") and v.get("prefill_tps") and v.get("total_s")):
                            continue   # no speed to report for this task: keep the prediction
                        job_s = predict.job_seconds(v.get("ttft_s"), v["decode_tps"], catalogue["tasks"][k]["output_tokens"],
                                                    measured_total_s=v.get("total_s"), measured_tokens=v.get("output_tokens"),
                                                    capped=bool(v.get("capped")))
                        results[m["id"]]["speed"][k] = {"decode_tps": _r(v.get("decode_tps")),
                                                        "prefill_tps": _r(v.get("prefill_tps")),
                                                        "ttft_s": _r(v.get("ttft_s")), "job_s": _r(job_s)}
                    if r.get("peak_rss_mb"):
                        results[m["id"]]["peak_ram_gb"] = round(r["peak_rss_mb"] / 1024, 2)
                else:
                    bench.quality_run(cfg, m["path"], st["task"], on_progress, cancelled)
            except bench.Cancelled:
                job["state"] = "cancelled"
                return
            except Exception as e:  # one model failing must not stop the others
                job["errors"].append({"model": m["name"], "step": st["label"], "error": str(e)[-900:]})
    job["step"], job["record"] = len(steps), None
    job["steps"].append({"label": "Updating the quality table", "model": None, "kind": "update"})
    try:
        if any(s["kind"] == "quality" for s in steps) or job["mode"] == "quality":
            job["outputs"] = bench.update_outputs(cfg)
    except BaseException as e:   # build_catalogue raises SystemExit when nothing is there yet
        job["errors"].append({"model": "-", "step": "Updating the quality table", "error": str(e)[-900:]})
    measured = {mid: r for mid, r in results.items() if r["speed"]}
    if measured:
        _save(measured, task_keys, job["mode"], False, models)
    job["pct"], job["eta_s"] = 100.0, 0
    job["state"] = "done"


def _r(v, nd=1):
    return round(v, nd) if isinstance(v, (int, float)) else None


# ---------------------------------------------------------------- simulated (no SLM_Bench on this PC)
def _run_simulated(job, steps, models, task_keys, hw, catalogue):
    tasks = {k: catalogue["tasks"][k] for k in task_keys}
    profile = predict.machine_profile(hw, catalogue, None)
    by_id = {m["id"]: m for m in models}
    results = {m["id"]: {"speed": {}, "quality": {}} for m in models}
    secs = [1.6 if s["kind"] == "speed" else 1.8 for s in steps]
    for i, st in enumerate(steps):
        job["step"] = i
        m = by_id[st["model"]]
        t0 = time.time()
        while time.time() - t0 < secs[i]:
            if job["_cancel"]:
                job["state"] = "cancelled"
                return
            time.sleep(0.1)
            frac = (time.time() - t0) / secs[i]
            total = sum(secs)
            job["pct"] = round(100 * (sum(secs[:i]) + secs[i] * min(1, frac)) / total, 1)
            n = bench.SPEED_K * len(tasks) if st["kind"] == "speed" else bench.N
            job["record"] = {"i": max(1, min(n, round(frac * n))), "n": n}
            tps = profile["decode_gbps"] / predict.size_gb(m["size_mb"]) * random.uniform(0.9, 1.08)
            job["live_tps"] = round(tps, 1)
            job["tps_history"] = (job["tps_history"] + [round(tps, 1)])[-60:]
        if st["kind"] == "speed":
            for k, t in tasks.items():
                sp = predict.speed(m["size_mb"], profile, t)
                f = random.uniform(0.94, 1.05)
                results[m["id"]]["speed"][k] = {"decode_tps": round(sp["decode_tps"] * f, 1),
                                                "prefill_tps": round(sp["prefill_tps"] * f, 1),
                                                "ttft_s": round(sp["ttft_s"] / f, 1), "job_s": round(sp["job_s"] / f, 1)}
            need = predict.ram_need_gb(m["size_mb"], m.get("kv_cache_mb_4k"))
            results[m["id"]]["peak_ram_gb"] = round(need * random.uniform(0.92, 1.0), 2)
        else:
            q = analysis.simulated_quality(st["task"], m.get("params_b"), catalogue)
            results[m["id"]]["quality"][st["task"]] = round(q * random.uniform(0.95, 1.05), 3) if q else None
    _save(results, task_keys, job["mode"], True, models)
    job["pct"], job["step"], job["record"] = 100.0, len(steps), None
    job["state"] = "done"
