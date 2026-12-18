"""Help me buy: predict how each PC in data/pcs.csv would handle a task, then pick three options.

For every PC: effective bandwidth = spec-sheet bandwidth x calibrated efficiency (predict.py), then for
every catalogue model: does it fit in RAM, how fast is one job, is its quality good enough. The PC's
result for the task is its best model. Then:
  Just right = the cheapest PC where a good-enough model finishes a job within GREEN_SECONDS
  Budget     = the cheapest PC that can run something at all (with its catch)
  Overkill   = the most capable PC, to show how little extra money buys
Prices in pcs.csv are SAMPLE values for the prototype.
"""
import csv
from pathlib import Path

from . import predict
from .hardware import theoretical_bandwidth_gbps

DATA = Path(__file__).resolve().parent.parent / "data"
OS_RESERVE_GB = 4.0


def load_pcs():
    with open(DATA / "pcs.csv", newline="", encoding="utf-8") as f:
        rows = list(csv.DictReader(f))
    for r in rows:
        for k in ("price_rm", "cores", "ram_gb", "mem_mts"):
            r[k] = int(r[k])
    return rows


def evaluate(pc, task_key, catalogue):
    task = catalogue["tasks"][task_key]
    cal = predict.calibration()
    theo = theoretical_bandwidth_gbps(pc["mem_mts"], 2)
    ref = catalogue["reference_machine"]
    profile = {"decode_gbps": round(theo * cal["efficiency"], 1),
               "prefill_gbps": round(ref["prefill_gbps"] * pc["cores"] / (ref.get("cores") or 8), 1)}
    free = pc["ram_gb"] - OS_RESERVE_GB
    best_q = max(m["quality"][task_key]["score"] for m in catalogue["models"] if task_key in m["quality"]) or 1
    options = []
    for m in catalogue["models"]:
        if task_key not in m["quality"]:
            continue
        need = predict.ram_need_gb(m["file_mb"])
        if need > free:
            continue
        sp = predict.speed(m["file_mb"], profile, task)
        q = m["quality"][task_key]["score"]
        options.append({"model": m["name"], "quality": q, "good_enough": q >= task["threshold"], **sp,
                        "ram_need_gb": need, "score": predict.score(q, best_q, sp["job_s"])})
    good = [o for o in options if o["good_enough"] and o["job_s"] <= predict.AMBER_SECONDS]
    pick = max(good, key=lambda o: (o["quality"], -o["job_s"])) if good else (max(options, key=lambda o: o["score"]) if options else None)
    if not pick:
        level, note = "red", "No tested model fits in this computer's memory."
    elif pick["good_enough"] and pick["job_s"] <= predict.GREEN_SECONDS:
        level, note = "green", "Good for this task."
    elif pick["good_enough"]:
        level, note = "amber", f"Works, but slow: about {round(pick['job_s'])} s per job."
    else:
        level, note = "amber", "Runs, but no model that fits is accurate enough for this task."
    return {**pc, "theoretical_gbps": theo, "effective_gbps": profile["decode_gbps"], "level": level, "note": note,
            "pick": pick, "score": pick["score"] if pick else 0,
            "speed_words": predict.speed_words(pick["decode_tps"]) if pick else None}


def recommend(task_key, budget, kind, catalogue):
    pcs = [evaluate(pc, task_key, catalogue) for pc in load_pcs() if kind in ("any", pc["kind"])]
    pcs.sort(key=lambda p: p["price_rm"])

    def rank(p):  # 3 = good and quick, 2 = good but slow, 1 = runs but not accurate enough, 0 = nothing runs
        if not p["pick"]:
            return 0
        return 3 if p["level"] == "green" else (2 if p["pick"]["good_enough"] else 1)

    top = max(rank(p) for p in pcs)
    best_level = [p for p in pcs if rank(p) == top]
    in_budget = [p for p in best_level if p["price_rm"] <= budget]
    just = (in_budget or best_level)[0]
    cheaper = [p for p in pcs if p["price_rm"] < just["price_rm"] and p["pick"]]
    budget_pc = cheaper[0] if cheaper else None
    pricier = [p for p in pcs if p["price_rm"] > just["price_rm"]]
    overkill = max(pricier, key=lambda p: (p["score"], p["price_rm"])) if pricier else None
    out = []
    for tier, p in (("BUDGET", budget_pc), ("JUST RIGHT", just), ("OVERKILL", overkill)):
        if p:
            out.append({"tier": tier, "over_budget": p["price_rm"] > budget, **p})
    saving = (overkill["price_rm"] - just["price_rm"]) if overkill else 0
    gain = (overkill["score"] - just["score"]) if overkill else 0
    return {"task": catalogue["tasks"][task_key], "options": out, "all": pcs, "saving_rm": saving, "gain_points": gain,
            "efficiency": predict.calibration()["efficiency"], "budget": budget}
