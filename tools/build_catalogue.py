"""Build data/catalogue.json (the shared "measured once" quality database) from SLM_Bench results.

    python tools\\build_catalogue.py                                   # default: ..\\SLM_Bench\\results\\full_n200
    python tools\\build_catalogue.py --results ..\\SLM_Bench\\results\\improved_n200

Quality does not depend on the PC (same GGUF + greedy decoding = same answers), so it is stored once per
model file. Speed numbers are kept too, but only as the reference machine's measurements: other PCs get
their speed from their own probe or from the bandwidth rule (see willitrun/predict.py).

Run it again whenever you benchmark a new model with SLM_Bench\\run.py: every *.summary.json in the
folder becomes one catalogue entry.
"""
import argparse
import json
import re
import statistics
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent.parent

# The three tasks, in everyday words. "threshold" = the quality a model needs to count as good enough.
TASKS = {
    "summarise": {"bench": "summarization", "label": "Summarise emails & PDFs", "metric": "ROUGE-Lsum",
                  "threshold": 0.25, "job": "summarise a 1-page article"},
    "extract": {"bench": "extraction", "label": "Pull info from documents", "metric": "relaxed pair F1",
                "threshold": 0.20, "job": "pull info from 1 document"},
    "redact": {"bench": "pii", "label": "Hide personal details", "metric": "F1 (model + rules)",
               "threshold": 0.70, "job": "hide personal details in 1 document"},
}


def norm(name):
    """Name used to match a file on the user's PC to a catalogue entry."""
    return re.sub(r"[^a-z0-9]", "", name.lower().replace("gguf", ""))


def describe(stem):
    s = stem.lower()
    family = "Llama 3.2" if "llama-3.2" in s else ("Qwen2.5" if "qwen" in s else stem.split("-")[0])
    m = re.search(r"(\d+(?:\.\d+)?)b", s.replace("2.5", "").replace("3.2", ""))
    size = m.group(1) if m else "?"
    qm = re.search(r"(q\d[_-]k[_-][sml]|q\d[_-]\d|q8[_-]0|f16|bf16)", s)
    quant = qm.group(1).upper().replace("-", "_") if qm else "?"
    return f"{family} {size}B", float(size) if size != "?" else None, quant


def quality(task, s, hybrid):
    q = s["quality"]
    if task == "summarise":
        return {"score": q["rougeLsum"]["mean"], "ci": q["rougeLsum"]["ci95"],
                "extra": {"rouge1": q["rouge1"]["mean"], "structure_ok": q.get("structure_adherence_rate")}}
    if task == "extract":
        return {"score": q["relaxed_pair"]["f1"], "ci": q.get("relaxed_pair_f1_ci95"),
                "extra": {"valid_json": q["valid_json_rate"]}}
    src = (hybrid or s)["quality"]
    strict = src["STRICT (invalid output = nothing found)"]
    return {"score": strict["exact_text_and_category"]["f1"], "ci": strict.get("f1_ci95"),
            "extra": {"valid_json": src["valid_json_rate"], "leakage": strict.get("char_leakage_rate"),
                      "with_rules": hybrid is not None}}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--results", default=str(HERE.parent / "SLM_Bench" / "results" / "full_n200"))
    ap.add_argument("--out", default=str(HERE / "data" / "catalogue.json"))
    a = ap.parse_args()
    folder = Path(a.results)
    models, decode_bw, prefill_bw, env = {}, [], [], None
    for f in sorted(folder.glob("*.summary.json")):
        if ".hybrid." in f.name:
            continue
        stem, bench = f.name.split("__")[:2]
        task = next((k for k, t in TASKS.items() if t["bench"] == bench), None)
        if not task:
            continue
        s = json.loads(f.read_text(encoding="utf-8"))
        hyb = f.with_name(f.name.replace(".summary.json", ".hybrid.summary.json"))
        hybrid = json.loads(hyb.read_text(encoding="utf-8")) if hyb.exists() else None
        name, params, quant = describe(stem)
        mb = s.get("model_file_mb")
        m = models.setdefault(stem, {"id": norm(stem), "file": stem + ".gguf", "name": name, "params_b": params,
                                     "quant": quant, "file_mb": round(mb, 1) if mb else None,
                                     "match": [norm(stem)], "quality": {}, "measured": {}})
        m["quality"][task] = quality(task, s, hybrid)
        sp = s["speed"]
        m["measured"][task] = {"decode_tps": sp["decode_tokens_per_s"], "prefill_tps": sp["prefill_tokens_per_s"],
                               "ttft_s": sp["mean_ttft_s"], "total_s": sp["mean_total_s"],
                               "prompt_tokens": sp["mean_prompt_tokens"], "output_tokens": sp["mean_output_tokens"],
                               "peak_rss_mb": s.get("peak_rss_mb")}
        if mb:
            decode_bw.append(sp["decode_tokens_per_s"] * mb / 1024)
            prefill_bw.append(sp["prefill_tokens_per_s"] * mb / 1024)
        env = env or s.get("env")
    if not models:
        raise SystemExit(f"No *.summary.json files found in {folder}")

    tasks = {}
    for k, t in TASKS.items():
        runs = [m["measured"][k] for m in models.values() if k in m["measured"]]
        tasks[k] = {**{x: t[x] for x in ("label", "metric", "threshold", "job")},
                    "prompt_tokens": round(statistics.mean(r["prompt_tokens"] for r in runs)),
                    "output_tokens": round(statistics.mean(r["output_tokens"] for r in runs))}
    cat = {
        "version": 1,
        "built": time.strftime("%Y-%m-%d %H:%M"),
        "source": f"SLM_Bench {folder.name}: 200 records per task, seed 42, Q4_K_M, 8 threads",
        "reference_machine": {
            "name": "Reference laptop (AMD Ryzen, 8 cores, 16 GB)",
            "cpu": (env or {}).get("cpu"), "cores": (env or {}).get("physical_cores"),
            "ram_gb": round((env or {}).get("ram_gb", 0)),
            # median of decode tok/s x file size: the machine's effective memory bandwidth (GB/s)
            "decode_gbps": round(statistics.median(decode_bw), 1),
            "prefill_gbps": round(statistics.median(prefill_bw), 1),
        },
        "tasks": tasks,
        "models": sorted(models.values(), key=lambda m: (m["file_mb"] or 0)),
    }
    Path(a.out).parent.mkdir(parents=True, exist_ok=True)
    Path(a.out).write_text(json.dumps(cat, indent=1), encoding="utf-8")
    print(f"Wrote {len(models)} models to {a.out}")
    print(f"Reference machine: decode {cat['reference_machine']['decode_gbps']} GB/s, "
          f"prefill {cat['reference_machine']['prefill_gbps']} GB/s")


if __name__ == "__main__":
    main()
