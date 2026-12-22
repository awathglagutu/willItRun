"""Turn hardware + catalogue + library + test results into the Results screen's data."""
import json
from pathlib import Path

from . import predict
from .settings import load_settings

DATA = Path(__file__).resolve().parent.parent / "data"


def load_json(name):
    return json.loads((DATA / name).read_text(encoding="utf-8"))


def free_ram_gb(hw):
    if hw.get("ram_free_gb") is not None:
        return hw["ram_free_gb"]
    return max(0.0, (hw.get("ram_gb") or 8) - 4)


def simulated_quality(task, params_b, catalogue):
    """Demo stand-in for a quality test on a model that is not in the catalogue: interpolate by size."""
    pts = sorted((m["params_b"], m["quality"][task]["score"]) for m in catalogue["models"]
                 if m.get("params_b") and task in m["quality"])
    if not pts:
        return None
    if not params_b:
        return pts[len(pts) // 2][1]
    if params_b <= pts[0][0]:
        return pts[0][1]
    for (x0, y0), (x1, y1) in zip(pts, pts[1:]):
        if params_b <= x1:
            return y0 + (y1 - y0) * (params_b - x0) / (x1 - x0)
    return pts[-1][1]


def build(hw, catalogue, library_models, task_keys):
    s = load_settings()
    last = s.get("last_results") or {}
    tested = last.get("models", {})
    profile = predict.machine_profile(hw, catalogue, s.get("probe"))
    free = free_ram_gb(hw)
    tasks = {k: catalogue["tasks"][k] for k in task_keys if k in catalogue["tasks"]}
    cat_by_id = {m["id"]: m for m in catalogue["models"]}

    rows, used_cat = [], set()
    for lm in library_models:
        if lm.get("error"):
            continue
        cat = cat_by_id.get(lm.get("catalogue_id"))
        if cat:
            used_cat.add(cat["id"])
        rows.append({"id": lm["id"], "name": lm["name"], "file_mb": lm["size_mb"], "params_b": lm.get("params_b"),
                     "quant": lm.get("quant"), "kv_mb": lm.get("kv_cache_mb_4k"), "on_pc": True, "cat": cat,
                     "test": tested.get(lm["id"])})
    for cat in catalogue["models"]:
        if cat["id"] not in used_cat:
            rows.append({"id": "cat:" + cat["id"], "name": cat["name"], "file_mb": cat["file_mb"],
                         "params_b": cat.get("params_b"), "quant": cat.get("quant"), "kv_mb": None, "on_pc": False,
                         "cat": cat, "test": None})

    models = []
    for r in rows:
        need = predict.ram_need_gb(r["file_mb"], r["kv_mb"])
        m = {"id": r["id"], "name": r["name"], "quant": r["quant"], "file_mb": r["file_mb"], "on_pc": r["on_pc"],
             "tested": bool(r["test"]), "ram_need_gb": need, "fit": predict.fit(need, free), "tasks": {}}
        if r["test"] and r["test"].get("peak_ram_gb"):
            m["ram_need_gb"] = r["test"]["peak_ram_gb"]
            m["fit"] = predict.fit(m["ram_need_gb"], free)
        for k, t in tasks.items():
            if r["test"] and (r["test"].get("speed", {}).get(k) or {}).get("decode_tps"):
                sp, sp_src = r["test"]["speed"][k], "simulated" if last.get("simulated") else "measured"
            else:
                sp, sp_src = predict.speed(r["file_mb"], profile, t), "predicted"
            q, q_src, ci = None, None, None
            if r["cat"] and k in r["cat"]["quality"]:
                q, ci, q_src = r["cat"]["quality"][k]["score"], r["cat"]["quality"][k].get("ci"), "lab"
            elif r["test"] and r["test"].get("quality", {}).get(k) is not None:
                q, q_src = r["test"]["quality"][k], "simulated"
            m["tasks"][k] = {**sp, "speed_source": sp_src, "speed_words": predict.speed_words(sp["decode_tps"]),
                             "quality": q, "quality_ci": ci, "quality_source": q_src,
                             "good_enough": q is not None and q >= t["threshold"]}
        models.append(m)

    verdicts = []
    for k, t in tasks.items():
        best_q = max((m["tasks"][k]["quality"] or 0) for m in models) or 1
        for m in models:
            m["tasks"][k]["score"] = predict.score(m["tasks"][k]["quality"] or 0, best_q, m["tasks"][k]["job_s"])
        runnable = [m for m in models if m["fit"] != "no"]
        good = [m for m in runnable if m["tasks"][k]["good_enough"] and m["tasks"][k]["job_s"] <= predict.AMBER_SECONDS]
        if good:
            best = max(good, key=lambda m: (m["tasks"][k]["quality"], m["on_pc"], -m["tasks"][k]["job_s"]))
            secs = best["tasks"][k]["job_s"]
            level = "green" if secs <= predict.GREEN_SECONDS else "amber"
            others = [m for m in good if m is not best]
            if level == "green":
                chip, line = "Runs well", f"Best model here: {best['name']} · about {round(secs)} seconds per job"
            else:
                chip = "Works, but slow"
                line = (f"Only {best['name']} is accurate enough · about {round(secs)} seconds per job" if not others
                        else f"Best model here: {best['name']} · about {round(secs)} seconds per job")
        elif runnable:
            best = max(runnable, key=lambda m: (m["tasks"][k]["quality"] or 0))
            level, chip = "amber", "Runs, but not accurate enough"
            line = f"No model that fits reaches the quality bar. Closest: {best['name']}"
        else:
            best, level, chip = None, "red", "Won't run"
            line = "None of the known models fits in this computer's free memory."
        verdicts.append({"task": k, "label": t["label"], "job": t["job"], "level": level, "chip": chip, "line": line,
                         "model_id": best["id"] if best else None,
                         "model_on_pc": bool(best and best["on_pc"]),
                         "speed_source": best["tasks"][k]["speed_source"] if best else None,
                         "quality_source": best["tasks"][k]["quality_source"] if best else None})

    cal = predict.calibration()
    machines = [{"name": x["name"], "decode_gbps": x["decode_gbps"], "sample": x.get("sample", False)}
                for x in cal.get("machines", [])]
    machines.append({"name": "Your PC", "decode_gbps": profile["decode_gbps"], "you": True})
    costs = load_json("costs.json")
    return {"profile": profile, "free_ram_gb": free, "ram_gb": hw.get("ram_gb"),
            "used_by_others_gb": round((hw.get("ram_gb") or 0) - free, 1), "tasks": tasks,
            "models": models, "verdicts": verdicts, "machines": machines, "costs": costs,
            "test": {"time": last.get("time"), "mode": last.get("mode"), "simulated": last.get("simulated", False),
                     "count": len(tested)}}
