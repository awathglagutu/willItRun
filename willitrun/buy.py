"""Help me buy: the recommendation engine.

For every PC in data/pcs.csv (made from the research workbook by tools/import_pcs.py):

1. Memory speed   spec bandwidth = memory MT/s x bus width (bits) / 8000. Bus width tells single (64-bit),
                  dual (128-bit) or wide (256-bit) memory, so one-stick machines are no longer overrated.
2. Real speed     x efficiency (data/calibration.json). Computed at the central value and at a low and a high
                  value, so every speed is a range and a verdict that flips inside the range is "borderline".
3. Each task      for every test-lab model that fits in RAM (RAM - 4 GB for Windows): seconds per job and whether
                  its quality passes the task's bar. The best model is kept: with prefer="speed" the quickest
                  good-enough one, with prefer="quality" the one at the highest quality LEVEL that still finishes
                  within 2 minutes. The pick for the other preference is kept too ("alt"), so the screen can name
                  the trade-off. Quality is reported in rounded levels (quality_level) because 200 documents
                  cannot separate models a few percent apart.
4. Several tasks  the PC is only as good as its weakest chosen task (lowest rank, lowest score).

Then: Just right (cheapest PC at the best level reachable, inside the budget when possible), Budget (cheapest
that runs at all), Overkill (the strongest, to show what extra money buys), Avoid (PCs that cost the same or
more than another PC and do worse: overspending), Upgrade tips (single-stick PCs scored with a second stick,
priced from data/upgrades.json) and a comparison with the user's own PC.
Prices in pcs.csv are dated research values; every result is an estimate.
"""
import csv
import json
from pathlib import Path

from . import images, predict
from .models import SHORT

DATA = Path(__file__).resolve().parent.parent / "data"
OS_RESERVE_GB = 4.0
RANK_LABEL = {3: "Runs all your tasks well", 2: "Works, but slowly", 1: "Runs, but not accurate enough", 0: "Won't run your tasks"}
RANK_LABEL_CHOSEN = {3: "Runs your models well", 2: "Works, but slowly", 1: "Too slow to use", 0: "Your models won't fit"}
RANK_LEVEL = {3: "green", 2: "amber", 1: "amber", 0: "red"}
CONF = {"High": 2, "Medium": 1, "Low": 0}
# Quality levels, relative to the best tested model for the task. Rounded on purpose: on 200 documents a few
# percent is within the noise, so 0.28 vs 0.29 ROUGE is "the same quality", not a ranking.
Q_TOP, Q_NEAR = 0.96, 0.90
Q_LABEL = {3: "Top quality", 2: "Near top", 1: "Passes", 0: "Below pass mark"}
PREFS = ("speed", "quality")


def quality_level(q, best_q, threshold):
    """0 below the pass mark, 1 passes, 2 near the best tested model, 3 as good as the best (within noise)."""
    if q is None or q < threshold:
        return 0
    r = q / best_q if best_q else 0
    return 3 if r >= Q_TOP else 2 if r >= Q_NEAR else 1


# ---------------------------------------------------------------- data
def load_pcs():
    with open(DATA / "pcs.csv", newline="", encoding="utf-8") as f:
        rows = list(csv.DictReader(f))
    pcs = []
    for r in rows:
        for k in ("price_rm", "cores", "threads", "ram_gb", "mem_mts", "bus_bits"):
            try:
                r[k] = int(float(r.get(k) or 0))
            except ValueError:
                r[k] = 0
        r["bus_bits"] = r["bus_bits"] or 128  # old CSVs had no bus width: assume dual channel
        r["threads"] = r["threads"] or r["cores"]
        t = (r.get("type") or r.get("kind") or "laptop").strip().lower()
        r["type"] = {"laptop": "Laptop", "desktop": "Desktop", "mini pc": "Mini PC"}.get(t, r.get("type") or "Laptop")
        r["kind"] = "laptop" if t == "laptop" else "desktop"
        r["platform"] = r.get("platform") or "x86"
        r["brand"] = r.get("brand") or ""
        r["model"] = r.get("model") or r.get("name") or r["id"]
        r["confidence"] = r.get("confidence") or "Medium"
        pcs.append(r)
    return pcs


def upgrade_prices():
    p = DATA / "upgrades.json"
    return json.loads(p.read_text(encoding="utf-8")) if p.exists() else {"stick_prices_rm": {}}


def efficiencies():
    cal = predict.calibration()
    e = cal.get("efficiency", 0.30)
    return {"low": cal.get("efficiency_low", round(e * 0.83, 2)), "mid": e, "high": cal.get("efficiency_high", round(e * 1.33, 2))}


# ---------------------------------------------------------------- scoring
def spec_gbps(pc):
    return round(pc["mem_mts"] * pc["bus_bits"] / 8000, 1)


def _pick(good, prefer):
    if prefer == "quality":   # highest level that finishes in time; within a level the quicker one
        return max(good, key=lambda o: (o["q_level"], o["job_s"] <= predict.GREEN_SECONDS, -o["job_s"]))
    # a quick, good-enough model beats a slightly more accurate slow one; then the most accurate
    return max(good, key=lambda o: (o["job_s"] <= predict.GREEN_SECONDS, o["quality"], -o["job_s"]))


def task_pick(file_profile, free_gb, task_key, catalogue, prefer="speed"):
    """Best catalogue model for one task on a machine with this profile and free RAM.
    Also returns, in pick["alt"], what the other preference would pick (when it is a different model), and in
    pick["by_level"] the quickest model reaching each quality level in time: what this PC can do at its best."""
    task = catalogue["tasks"][task_key]
    best_q = max(m["quality"][task_key]["score"] for m in catalogue["models"] if task_key in m["quality"]) or 1
    opts = []
    for m in catalogue["models"]:
        if task_key not in m["quality"]:
            continue
        need = predict.ram_need_gb(m["file_mb"])
        if need > free_gb:
            continue
        sp = predict.speed(m["file_mb"], file_profile, task)
        q = m["quality"][task_key]["score"]
        opts.append({"model": m["name"], "file_mb": m["file_mb"], "quality": round(q, 3), "good_enough": q >= task["threshold"],
                     "q_level": quality_level(q, best_q, task["threshold"]), "q_rel": round(q / best_q, 3),
                     "job_s": sp["job_s"], "decode_tps": sp["decode_tps"], "ram_need_gb": need,
                     "score": predict.score(q, best_q, sp["job_s"])})
    if not opts:
        return None, 0
    good = [o for o in opts if o["good_enough"] and o["job_s"] <= predict.AMBER_SECONDS]
    if good:
        pick = dict(_pick(good, prefer))
        rank = 3 if pick["job_s"] <= predict.GREEN_SECONDS else 2
        other = _pick(good, "speed" if prefer == "quality" else "quality")
        pick["alt"] = ({k: other[k] for k in ("model", "file_mb", "quality", "q_level", "job_s", "ram_need_gb")}
                       if other["model"] != pick["model"] and other["q_level"] != pick["q_level"] else None)
        pick["by_level"] = {lv: {k: o[k] for k in ("model", "q_level", "job_s")} for lv in (1, 2, 3)
                            for o in [min((x for x in good if x["q_level"] >= lv), key=lambda x: x["job_s"], default=None)] if o}
    else:
        pick = dict(max(opts, key=lambda o: o["score"]))
        pick["alt"], pick["by_level"] = None, {}
        rank = 1
    return pick, rank


def chosen_pick(file_profile, free_gb, task_key, catalogue, chosen):
    """User-chosen models: EVERY chosen model must run this task. The PC is judged on fit and speed only
    (the user already saw each model's quality in the picker). Returns the limiting (slowest) model."""
    task = catalogue["tasks"][task_key]
    per = []
    for m in chosen:
        need = m["ram_need_gb"]
        q = (m.get("quality") or {}).get(task_key)
        row = {"model": m["name"], "model_id": m["id"], "file_mb": m["file_mb"], "ram_need_gb": need, "tested": m["tested"],
               "quality": q["score"] if q else None, "good_enough": q["pass"] if q else None}
        if need > free_gb:
            row.update({"rank": 0, "job_s": None, "decode_tps": None, "score": 0})
        else:
            sp = predict.speed(m["file_mb"], file_profile, task)
            rank = 3 if sp["job_s"] <= predict.GREEN_SECONDS else 2 if sp["job_s"] <= predict.AMBER_SECONDS else 1
            row.update({"rank": rank, "job_s": sp["job_s"], "decode_tps": sp["decode_tps"],
                        "score": predict.score(1, 1, sp["job_s"])})
        per.append(row)
    worst = min(per, key=lambda r: (r["rank"], -(r["job_s"] or 1e9)))
    pick = dict(worst) if worst["job_s"] is not None else None
    return pick, worst["rank"], per


def evaluate_profile(decode_gbps, prefill_gbps, ram_gb, task_keys, catalogue, chosen=None, prefer="speed"):
    profile = {"decode_gbps": decode_gbps, "prefill_gbps": prefill_gbps}
    free = ram_gb - OS_RESERVE_GB
    out, ranks, scores = {}, [], []
    for k in task_keys:
        if chosen:
            pick, rank, per = chosen_pick(profile, free, k, catalogue, chosen)
            out[k] = {"pick": pick, "rank": rank, "per_model": per}
            ranks.append(rank)
            scores.append(min(r["score"] for r in per))
            continue
        pick, rank = task_pick(profile, free, k, catalogue, prefer)
        out[k] = {"pick": pick, "rank": rank}
        ranks.append(rank)
        scores.append(pick["score"] if pick else 0)
    return out, (min(ranks) if ranks else 0), (min(scores) if scores else 0)


def evaluate(pc, task_keys, catalogue, eff, chosen=None, prefer="speed"):
    ref = catalogue["reference_machine"]
    spec = spec_gbps(pc)
    prefill = ref["prefill_gbps"] * (pc["cores"] or ref.get("cores") or 8) / (ref.get("cores") or 8)
    runs = {}
    for name, e in eff.items():
        runs[name] = evaluate_profile(spec * e, prefill, pc["ram_gb"], task_keys, catalogue, chosen, prefer)
    tasks_mid, rank, score = runs["mid"]
    tasks = {}
    for k in task_keys:
        p = tasks_mid[k]["pick"]
        tasks[k] = {"rank": tasks_mid[k]["rank"], "level": RANK_LEVEL[tasks_mid[k]["rank"]]}
        if p:
            # same model, slow and fast ends of the efficiency range
            task = catalogue["tasks"][k]
            lo = predict.speed(p["file_mb"], {"decode_gbps": spec * eff["low"], "prefill_gbps": prefill}, task)
            hi = predict.speed(p["file_mb"], {"decode_gbps": spec * eff["high"], "prefill_gbps": prefill}, task)
            tasks[k].update(p)
            tasks[k]["job_range"] = [round(hi["job_s"]), round(lo["job_s"])]
            tasks[k]["words_range"] = [round(lo["decode_tps"] * 0.75, 1), round(hi["decode_tps"] * 0.75, 1)]
            a = p.get("alt")
            if a:
                alo = predict.speed(a["file_mb"], {"decode_gbps": spec * eff["low"], "prefill_gbps": prefill}, task)
                ahi = predict.speed(a["file_mb"], {"decode_gbps": spec * eff["high"], "prefill_gbps": prefill}, task)
                tasks[k]["alt"] = {**a, "job_range": [round(ahi["job_s"]), round(alo["job_s"])]}
    weakest = min(task_keys, key=lambda k: (tasks[k]["rank"], tasks[k].get("score", 0)))
    models_on_pc = None
    if chosen:
        prof = lambda e: {"decode_gbps": spec * e, "prefill_gbps": prefill}
        models_on_pc = []
        for m in chosen:
            rows = [r for k in task_keys for r in tasks_mid[k]["per_model"] if r["model_id"] == m["id"]]
            slow_k = max(task_keys, key=lambda k: predict.speed(m["file_mb"], prof(eff["mid"]), catalogue["tasks"][k])["job_s"])
            t = catalogue["tasks"][slow_k]
            fits = m["ram_need_gb"] <= pc["ram_gb"] - OS_RESERVE_GB
            models_on_pc.append({
                "id": m["id"], "name": m["name"], "tested": m["tested"], "ram_need_gb": m["ram_need_gb"], "fits": fits,
                "rank": min(r["rank"] for r in rows), "slowest_task": slow_k,
                "job_range": [round(predict.speed(m["file_mb"], prof(eff["high"]), t)["job_s"]),
                              round(predict.speed(m["file_mb"], prof(eff["low"]), t)["job_s"])] if fits else None,
                "words_range": [round(spec * eff["low"] / predict.size_gb(m["file_mb"]) * 0.75, 1),
                                round(spec * eff["high"] / predict.size_gb(m["file_mb"]) * 0.75, 1)] if fits else None})
    labels = RANK_LABEL_CHOSEN if chosen else RANK_LABEL
    quality = None
    if not chosen:
        # the PC is only as good as its weakest task, for quality too
        lv = [tasks[k].get("q_level", 0) if tasks[k]["rank"] >= 2 else 0 for k in task_keys]
        rel = [tasks[k].get("q_rel", 0) if tasks[k]["rank"] >= 2 else 0 for k in task_keys]
        spd = [max(0.0, min(1.0, (predict.AMBER_SECONDS - tasks[k]["job_s"]) / (predict.AMBER_SECONDS - 10)))
               if tasks[k].get("job_s") is not None and tasks[k]["rank"] >= 2 else 0 for k in task_keys]
        quality = {"level": min(lv), "label": Q_LABEL[min(lv)], "rel": min(rel), "speed_score": round(100 * min(spd))}
    return {"spec_gbps": spec, "eff_gbps": round(spec * eff["mid"], 1),
            "eff_range": [round(spec * eff["low"], 1), round(spec * eff["high"], 1)],
            "rank": rank, "level": RANK_LEVEL[rank], "verdict": labels[rank], "score": score,
            "borderline": len({runs["low"][1], runs["mid"][1], runs["high"][1]}) > 1,
            "tasks": tasks, "weakest": weakest, "models_on_pc": models_on_pc, "quality": quality,
            "fits": fits_label(pc["ram_gb"], catalogue, chosen)}


def fits_label(ram_gb, catalogue, chosen=None):
    free = ram_gb - OS_RESERVE_GB
    if chosen:
        fitting = [m for m in chosen if m["ram_need_gb"] <= free]
        miss = [m for m in chosen if m not in fitting]
        big = max(chosen, key=lambda m: m["ram_need_gb"])
        return {"text": "Fits all your models" if not miss else f"{miss[0]['name']} won't fit",
                "biggest": max(fitting, key=lambda m: m["file_mb"])["name"] if fitting else None,
                "ok": not miss, "all": not miss, "need_gb": big["ram_need_gb"], "missing": [m["name"] for m in miss]}
    fitting = [m for m in catalogue["models"] if predict.ram_need_gb(m["file_mb"]) <= free]
    if not fitting:
        return {"text": "No test model fits", "biggest": None, "ok": False}
    big = max(fitting, key=lambda m: m["file_mb"])
    return {"text": f"Fits up to {big['name']}", "biggest": big["name"], "ok": True,
            "all": len(fitting) == len(catalogue["models"])}


# ---------------------------------------------------------------- explanations
def why(pc, ev, catalogue, chosen=None):
    b, mem = pc["bus_bits"], f"{pc['mem_type']}-{pc['mem_mts']}"
    out = []
    if b <= 64:
        txt = f"Only one memory channel ({mem}): about {ev['spec_gbps']:g} GB/s"
        if str(pc.get("upgradeable", "")).lower().startswith("yes"):
            txt += ". A second stick would double it"
        out.append({"kind": "warn", "text": txt})
    elif b >= 256:
        out.append({"kind": "ok", "text": f"Extra-wide 256-bit memory ({mem}): about {ev['spec_gbps']:g} GB/s"})
    else:
        out.append({"kind": "ok", "text": f"Dual-channel memory ({mem}): about {ev['spec_gbps']:g} GB/s"})
    f = ev["fits"]
    if chosen:
        free = round(pc["ram_gb"] - OS_RESERVE_GB, 1)
        out.append({"kind": "ok" if f["ok"] else "bad",
                    "text": f"{pc['ram_gb']} GB RAM: " + (f"fits all your models (the biggest needs {f['need_gb']:g} GB)" if f["ok"]
                                                          else f"{', '.join(f['missing'])} needs more than the {free:g} GB left after Windows")})
        for m in ev["models_on_pc"]:
            tag = "" if m["tested"] else " (quality not tested)"
            if not m["fits"]:
                out.append({"kind": "bad", "text": f"{m['name']}: won't fit, needs {m['ram_need_gb']:g} GB{tag}"})
            else:
                lo, hi = m["job_range"]
                span = f"{lo}-{hi} s" if lo != hi else f"{lo} s"
                out.append({"kind": "ok" if m["rank"] == 3 else "warn",
                            "text": f"{m['name']}: about {span} per job when {SHORT.get(m['slowest_task'], m['slowest_task'])}{tag}"})
        if pc["confidence"] == "Low":
            out.append({"kind": "warn", "text": "Memory layout not confirmed by the seller: check before buying"})
        if pc["platform"] == "mac":
            out.append({"kind": "info", "text": "macOS: runs local AI well, but it is not a Windows PC"})
        elif pc["platform"] == "arm":
            out.append({"kind": "info", "text": "Windows on ARM: check your apps support it"})
        return out
    out.append({"kind": "ok" if f["ok"] and f.get("all") else ("warn" if f["ok"] else "bad"),
                "text": f"{pc['ram_gb']} GB RAM: " + (f"fits every test model, up to {f['biggest']}" if f.get("all")
                                                      else (f"fits up to {f['biggest']}" if f["ok"] else "too little for any test model"))})
    for k, t in ev["tasks"].items():
        label = catalogue["tasks"][k]["label"]
        if t["rank"] == 0:
            out.append({"kind": "bad", "text": f"{label}: no model fits"})
        elif t["rank"] == 1:
            out.append({"kind": "warn", "text": f"{label}: nothing that fits is accurate enough"})
        else:
            lo, hi = t["job_range"]
            span = f"{lo}-{hi} s" if lo != hi else f"{lo} s"
            out.append({"kind": "ok" if t["rank"] == 3 else "warn",
                        "text": f"{label}: {t['model']}, about {span} per job, {Q_LABEL[t.get('q_level', 1)].lower()}"})
    if pc["confidence"] == "Low":
        out.append({"kind": "warn", "text": "Memory layout not confirmed by the seller: check before buying"})
    if pc["platform"] == "mac":
        out.append({"kind": "info", "text": "macOS: runs local AI well, but it is not a Windows PC"})
    elif pc["platform"] == "arm":
        out.append({"kind": "info", "text": "Windows on ARM: check your apps support it"})
    return out


def view(pc, ev, catalogue, budget, chosen=None):
    srcs = []
    for part in (pc.get("source_links") or "").split(" | "):
        if " :: " in part:
            t, u = part.split(" :: ", 1)
            srcs.append({"title": t, "url": u})
    img, cpu_img = images.pc_image(pc["model"], pc.get("image", "")), images.cpu_image(pc["cpu"])
    return {**{k: pc.get(k) for k in ("id", "type", "kind", "platform", "brand", "model", "sku", "price_rm", "price_type",
                                     "price_checked", "cpu", "cores", "threads", "ram_gb", "mem_type", "mem_mts", "bus_bits",
                                     "ram_layout", "upgradeable", "confidence", "notes")},
            "name": f"{pc['brand']} {pc['model']}".strip(), **ev, "over_budget": pc["price_rm"] > budget,
            "image": f"/images/pc/{img}" if img else None, "cpu_image": f"/images/cpu/{cpu_img}" if cpu_img else None,
            "sources": srcs, "why": why(pc, ev, catalogue, chosen)}


# ---------------------------------------------------------------- recommendation
def _upgradeable(pc):
    return str(pc.get("upgradeable", "")).lower().startswith("yes")


def _refine(pick, pool):
    """Near-tie rule: a PC of the same level costing at most 5% more but clearly better (5+ points) wins."""
    near = [v for v in pool if v["rank"] == pick["rank"] and v["price_rm"] <= pick["price_rm"] * 1.05
            and v["score"] >= pick["score"] + 5 and not v["borderline"]]
    return max(near, key=lambda v: (v["score"], -v["price_rm"])) if near else pick


def recommend(task_keys, budget, kind, include_other, catalogue, own=None, chosen=None, prefer="speed"):
    task_keys = [k for k in task_keys if k in catalogue["tasks"]] or ["summarise"]
    prefer = prefer if prefer in PREFS else "speed"
    eff = efficiencies()
    pcs = [p for p in load_pcs() if (kind == "any" or p["kind"] == kind) and (include_other or p["platform"] == "x86")]
    hidden_other = 0 if include_other else sum(1 for p in load_pcs() if p["platform"] != "x86" and (kind == "any" or p["kind"] == kind))
    chosen = chosen or None
    labels = RANK_LABEL_CHOSEN if chosen else RANK_LABEL
    views = [view(p, evaluate(p, task_keys, catalogue, eff, chosen, prefer), catalogue, budget, chosen) for p in pcs]
    mode = _mode(task_keys, catalogue, chosen)
    what = "models" if chosen else "tasks"
    if not views:
        return {"tasks": [_task(catalogue, k) for k in task_keys], "options": [], "all": [], "avoid": [], "upgrades": [],
                "budget": budget, "efficiency": eff, "hidden_other": hidden_other, "your_pc": None, "mode": mode}
    by_id = {v["id"]: v for v in views}
    order = lambda v: (v["price_rm"], -CONF.get(v["confidence"], 1), -_upgradeable(v), -v["score"])

    # Just right: the cheapest PC at the best level reachable INSIDE the budget (a safe verdict first);
    # only when nothing fits the budget, the cheapest PC at the best level overall.
    safe_order = lambda v: (v["borderline"],) + order(v)
    affordable = [v for v in views if v["price_rm"] <= budget]
    pool = affordable or views
    top = max(v["rank"] for v in pool)
    just = _refine(sorted([v for v in pool if v["rank"] == top], key=safe_order)[0], pool)
    stretch = None
    higher = sorted([v for v in views if v["rank"] > just["rank"]], key=safe_order)
    if higher:
        s = _refine(higher[0], higher)
        stretch = {"id": s["id"], "extra_rm": s["price_rm"] - just["price_rm"],
                   "text": f"Stretch: the {s['name']} reaches \"{s['verdict'].lower()}\" for RM{s['price_rm'] - just['price_rm']:,} more."}
    cheaper = sorted([v for v in views if v["price_rm"] < just["price_rm"] and v["rank"] >= 1], key=order)
    budget_pick = cheaper[0] if cheaper else None
    pricier = [v for v in views if v["price_rm"] > just["price_rm"]]
    overkill = max(pricier, key=lambda v: (v["score"], v["rank"], -v["price_rm"])) if pricier else None

    options = []
    for tier, v in (("budget", budget_pick), ("just_right", just), ("overkill", overkill)):
        if v:
            o = {"tier": tier, "id": v["id"]}
            if tier == "budget":
                if v["rank"] >= just["rank"]:
                    o["catch"] = (f"Saves RM{just['price_rm'] - v['price_rm']:,} and still {v['verdict'].lower()}"
                                  + (", but only just: it may feel slow" if v["borderline"] else ""))
                else:
                    o["catch"] = f"Saves RM{just['price_rm'] - v['price_rm']:,}, but: {v['verdict'].lower()}"
            if tier == "just_right" and v["price_rm"] > budget:
                o["catch"] = f"RM{v['price_rm'] - budget:,} over your budget: nothing cheaper runs your {what}"
            if tier == "overkill":
                gain = v["score"] - just["score"]
                o["extra_rm"] = v["price_rm"] - just["price_rm"]
                o["gain"] = gain
                if v["rank"] > just["rank"]:
                    o["catch"] = f"RM{o['extra_rm']:,} more, and it {v['verdict'].lower()}"
                else:
                    o["catch"] = (f"RM{o['extra_rm']:,} more for no real gain on your {what}" if gain <= 3 else
                                  f"RM{o['extra_rm']:,} more for {gain} more points on your {what}")
            options.append(o)

    # Avoid: another PC costs the same or less and does better
    avoid = []
    for a in views:
        better = [b for b in views if b is not a and b["price_rm"] <= a["price_rm"] and
                  (b["rank"] > a["rank"] or (b["rank"] == a["rank"] and b["score"] >= a["score"] + 5) or
                   (b["rank"] >= a["rank"] and b["score"] >= a["score"] - 1 and b["price_rm"] <= a["price_rm"] * 0.95))]
        if not better:
            continue
        b = max(better, key=lambda x: (x["rank"], x["score"], -x["price_rm"]))
        a["dominated_by"] = b["id"]
        ratio = b["eff_gbps"] / a["eff_gbps"] if a["eff_gbps"] else 0
        saving = a["price_rm"] - b["price_rm"]
        other = b["name"] if b["name"] != a["name"] else f"same model with {b['cpu']}"
        money = "costs the same" if saving == 0 else f"costs RM{saving:,} less"
        speed = (f"is about {ratio:.1f}x faster at AI" if ratio >= 1.15 else
                 f"handles your {what} better" if b["rank"] > a["rank"] else
                 f"scores higher on your {what}" if b["score"] >= a["score"] + 5 else f"runs your {what} just as well")
        avoid.append({"id": a["id"], "better_id": b["id"], "saving_rm": saving, "ratio": round(ratio, 2),
                      "text": f"The {other} {money} and {speed}."})
    avoid.sort(key=lambda x: (x["saving_rm"] + 1000 * (by_id[x['better_id']]["rank"] - by_id[x['id']]["rank"]), x["ratio"]), reverse=True)

    # Upgrade tips: single-stick PCs with a free slot, re-scored with a second matching stick
    prices = upgrade_prices().get("stick_prices_rm", {})
    upgrades = []
    for p in pcs:
        if p["bus_bits"] > 64 or not _upgradeable(p) or p["mem_type"] not in prices:
            continue
        stick = prices[p["mem_type"]].get(str(p["ram_gb"]))
        if not stick:
            continue
        q = {**p, "bus_bits": 128, "ram_gb": p["ram_gb"] * 2, "price_rm": p["price_rm"] + stick}
        ev = evaluate(q, task_keys, catalogue, eff, chosen, prefer)
        base = by_id[p["id"]]
        if ev["rank"] <= base["rank"] and ev["score"] < base["score"] + 8:
            continue
        rivals = [v for v in views if v["id"] != p["id"] and v["price_rm"] <= q["price_rm"] and
                  (v["rank"], v["score"]) >= (ev["rank"], ev["score"])]
        rival = min(rivals, key=lambda v: v["price_rm"]) if rivals else None
        upgrades.append({
            "id": p["id"], "stick": f"{p['ram_gb']} GB {p['mem_type']}", "stick_rm": stick, "total_rm": q["price_rm"],
            "before": {"rank": base["rank"], "score": base["score"], "eff_gbps": base["eff_gbps"], "verdict": base["verdict"]},
            "after": {"rank": ev["rank"], "score": ev["score"], "eff_gbps": ev["eff_gbps"], "verdict": ev["verdict"]},
            "worth_it": rival is None, "rival_id": rival["id"] if rival else None,
            "text": (f"Adding a second {p['ram_gb']} GB stick (about RM{stick:,}) doubles memory speed: {ev['verdict'].lower()}."
                     + (f" But the {rival['name']} already does this for RM{q['price_rm'] - rival['price_rm']:,} less in total."
                        if rival else " Cheaper than any PC on the list that does as well.")),
        })
    upgrades.sort(key=lambda u: (u["worth_it"], u["after"]["rank"], u["after"]["score"] - u["before"]["score"], -u["total_rm"]), reverse=True)

    your_pc = None
    if own:
        tasks, rank, score = evaluate_profile(own["decode_gbps"], own["prefill_gbps"], own["ram_gb"], task_keys, catalogue,
                                              chosen, prefer)
        enough = rank >= just["rank"] and score >= just["score"] - 5
        ratio = just["eff_gbps"] / own["decode_gbps"] if own["decode_gbps"] else 0
        if enough:
            text = "Your PC already reaches this level. You may not need to buy anything."
        elif ratio >= 1.15:
            text = f"Your PC: {labels[rank].lower()}. The Just right pick would be about {ratio:.1f}x faster."
        else:
            text = f"Your PC: {labels[rank].lower()}. The Just right pick has more memory, not more speed."
        your_pc = {"rank": rank, "score": score, "verdict": labels[rank], "level": RANK_LEVEL[rank], "source": own["source"],
                   "eff_gbps": own["decode_gbps"], "ram_gb": own["ram_gb"], "enough": enough, "text": text}

    return {"tasks": [_task(catalogue, k) for k in task_keys], "budget": budget, "kind": kind, "include_other": include_other,
            "hidden_other": hidden_other, "efficiency": eff, "options": options, "stretch": stretch, "prefer": prefer,
            "ladder": None if chosen else _ladder(views, task_keys, catalogue, budget, just),
            "avoid": avoid, "upgrades": upgrades[:3], "your_pc": your_pc, "mode": mode,
            "all": sorted(views, key=lambda v: (-v["rank"], -v["score"], v["price_rm"]))}


def _ladder(views, task_keys, catalogue, budget, just):
    """What spending more unlocks. For each task: the cheapest PC on this list that reaches each quality level
    within 2 minutes per job (whatever the speed/accuracy preference picked). Levels one PC reaches together are
    merged into one step, so a task where the cheapest PC already gets top quality shows a single step."""
    def cheapest(able):
        return min(able, key=lambda x: (x["price_rm"], x["borderline"], -x["score"])) if able else None

    out = []
    for k in task_keys:
        steps = []
        for lv in (1, 2, 3):
            v = cheapest([x for x in views if lv in (x["tasks"][k].get("by_level") or {})])
            if not v:
                continue
            m = v["tasks"][k]["by_level"][lv]
            if steps and steps[-1]["pc"] == v["id"]:
                st = steps[-1]          # same PC reaches this level too: raise that step instead of adding one
            else:
                st = {"from_level": lv, "pc": v["id"], "name": v["name"], "price_rm": v["price_rm"],
                      "over_budget": v["price_rm"] > budget,
                      "just_right": lv in (just["tasks"][k].get("by_level") or {})}
                steps.append(st)
            st.update({"level": lv, "label": Q_LABEL[lv], "model": m["model"], "job_s": round(m["job_s"]),
                       "quick": m["job_s"] <= predict.GREEN_SECONDS})
        for st in steps:   # the same level without the wait: cheapest PC that does it in 30 s or less
            if st["quick"]:
                st["quick_pc"] = None
                continue
            q = cheapest([x for x in views if (x["tasks"][k].get("by_level") or {}).get(st["level"], {}).get("job_s", 1e9)
                          <= predict.GREEN_SECONDS])
            st["quick_pc"] = ({"pc": q["id"], "name": q["name"], "price_rm": q["price_rm"], "over_budget": q["price_rm"] > budget,
                               "job_s": round(q["tasks"][k]["by_level"][st["level"]]["job_s"])} if q else None)
        top = max(catalogue["models"], key=lambda m: (m["quality"].get(k) or {}).get("score", -1))
        out.append({"key": k, "label": catalogue["tasks"][k]["label"], "best_model": top["name"],
                    "max_level": steps[-1]["level"] if steps else 0, "steps": steps})
    return out


def _mode(task_keys, catalogue, chosen):
    """What the results are based on, with plain warnings about quality."""
    if not chosen:
        return {"kind": "auto", "models": []}
    notes = []
    untested = [m["name"] for m in chosen if not m["tested"]]
    for k in task_keys:
        t = catalogue["tasks"][k]
        scored = [(m, m["quality"][k]) for m in chosen if m["tested"] and k in m["quality"]]
        if scored and not any(q["pass"] for _, q in scored):
            best_m, best_q = max(scored, key=lambda x: x[1]["score"])
            notes.append(f"None of your models passed {SHORT.get(k, k)} in our tests (best: {best_m['name']}, "
                         f"{t['metric']} {best_q['score']:.2f}, pass mark {t['threshold']:.2f})"
                         + (f". {', '.join(untested)} not tested." if untested else "."))
    return {"kind": "chosen", "models": [{"id": m["id"], "name": m["name"], "tested": m["tested"], "ram_need_gb": m["ram_need_gb"]}
                                         for m in chosen],
            "quality_notes": notes, "untested": untested,
            "need_gb": max(m["ram_need_gb"] for m in chosen)}


def _task(catalogue, k):
    t = catalogue["tasks"][k]
    return {"key": k, "label": t["label"], "job": t["job"], "threshold": t["threshold"], "metric": t["metric"]}
