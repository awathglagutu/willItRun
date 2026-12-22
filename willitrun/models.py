"""The models a user can pick in Help me buy.

Three kinds, all in one list:
- tested:   the test-lab models in catalogue.json (quality measured on our three tasks)
- popular:  well-known models in data/model_info.json that we have NOT benchmarked
- yours:    GGUF files found on this PC ("My models") that are not in the test lab

For every model, speed and RAM come from the file size (the same rule for all), so they are as
reliable for untested models as for tested ones. Only quality is unknown for untested models, and
it is never guessed: the maker's general benchmark score is shown as a labelled reference only.
"""
import json
from pathlib import Path

from . import predict
from .library import norm

DATA = Path(__file__).resolve().parent.parent / "data"
SHORT = {"summarise": "summarising", "extract": "pulling info", "redact": "hiding personal details"}


def info():
    p = DATA / "model_info.json"
    return json.loads(p.read_text(encoding="utf-8")) if p.exists() else {"references": {}, "models": [], "sources": {}}


def _reference(name, inf):
    r = inf.get("references", {}).get(name)
    if not r:
        return None
    src = inf.get("sources", {}).get(r.get("source"), {})
    return {"value": r["value"], "variant": r.get("variant"), "metric": inf.get("reference_metric", "MMLU"),
            "source": src.get("title"), "url": src.get("url")}


def pool(catalogue, lib_models=()):
    inf = info()
    lib_models = list(lib_models or [])
    on_pc_ids = {m.get("catalogue_id") for m in lib_models if m.get("catalogue_id")}
    out = []

    for m in catalogue["models"]:
        q = {}
        for k, t in catalogue["tasks"].items():
            if k in m.get("quality", {}):
                s = m["quality"][k]["score"]
                q[k] = {"score": round(s, 3), "pass": s >= t["threshold"], "ci": m["quality"][k].get("ci")}
        out.append({"id": m["id"], "name": m["name"], "kind": "tested", "tested": True, "params_b": m.get("params_b"),
                    "quant": m.get("quant"), "file_mb": m["file_mb"], "kv_mb": None, "quality": q,
                    "on_your_pc": m["id"] in on_pc_ids, "reference": _reference(m["name"], inf)})

    names = {norm(m["name"]) for m in out}
    for u in inf.get("models", []):
        if norm(u["name"]) in names:
            continue
        out.append({"id": u["id"], "name": u["name"], "kind": "popular", "tested": False, "maker": u.get("maker"),
                    "params_b": u.get("params_b"), "quant": u.get("quant"), "file_mb": u["file_mb"], "kv_mb": u.get("kv_mb"),
                    "quality": {}, "match": u.get("match", []), "gguf": u.get("gguf"), "note": u.get("note"),
                    "on_your_pc": False, "reference": _reference(u["name"], inf)})

    for lm in lib_models:
        if lm.get("in_catalogue") or lm.get("error") or not lm.get("size_mb"):
            continue
        n = norm(lm.get("file") or "") + norm(lm.get("name") or "")
        hit = next((u for u in out if u["kind"] == "popular" and any(k in n for k in u["match"])), None)
        if hit:
            hit["on_your_pc"], hit["lib_id"] = True, lm["id"]
            continue
        out.append({"id": "lib-" + lm["id"], "name": lm["name"], "kind": "yours", "tested": False,
                    "params_b": lm.get("params_b"), "quant": lm.get("quant"), "file_mb": lm["size_mb"],
                    "kv_mb": lm.get("kv_cache_mb_4k"), "quality": {}, "on_your_pc": True, "file": lm.get("file"),
                    "lib_id": lm["id"],
                    "reference": None})

    for m in out:
        m["ram_need_gb"] = predict.ram_need_gb(m["file_mb"], m["kv_mb"])
        m["min_pc_ram_gb"] = _pc_ram_for(m["ram_need_gb"])
        m.pop("match", None)
    _badges(out, catalogue)
    return out


def _pc_ram_for(need_gb, reserve=4.0):
    for size in (8, 16, 24, 32, 48, 64, 96, 128):
        if size - reserve >= need_gb:
            return size
    return None


def _badges(models, catalogue):
    tested = [m for m in models if m["tested"]]
    for m in models:
        m["badges"] = []
    for k, t in catalogue["tasks"].items():
        scored = [m for m in tested if k in m["quality"]]
        if not scored:
            continue
        best = max(scored, key=lambda m: m["quality"][k]["score"])
        best["badges"].append({"task": k, "text": f"Best at {SHORT.get(k, t['label'].lower())}"})
        passing = [m for m in scored if m["quality"][k]["pass"]]
        if passing:
            small = min(passing, key=lambda m: m["file_mb"])
            if small is not best:
                small["badges"].append({"task": k, "text": f"Smallest that passes {SHORT.get(k, t['label'].lower())}"})


def by_ids(pool_list, ids):
    want = [i for i in ids if i]
    idx = {m["id"]: m for m in pool_list}
    return [idx[i] for i in want if i in idx]
