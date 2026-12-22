"""Build data/catalogue.json (the shared "measured once" quality table) from SLM_Bench results.

    python tools\\build_catalogue.py                                   # default: ..\\SLM_Bench\\results\\full_n200
    python tools\\build_catalogue.py --results ..\\SLM_Bench\\results\\full_n200 --results D:\\more_runs

Quality does not depend on the PC (same GGUF + greedy decoding = same answers), so it is stored once per
model file. Speed numbers are kept too, but only as the reference machine's measurements: other PCs get
their speed from their own probe or from the bandwidth rule (see willitrun/predict.py).

Will It Run? calls build() itself after every real benchmark, so the quality table updates automatically.
You can also run this script by hand after benchmarking with SLM_Bench\\run.py.

Rules:
- only plain runs count (n=200, seed 42, no pipeline suffix such as __constrained); a
  <name>.rescored.summary.json written by rescore.py is used instead of the original when it exists
- "Hide personal details" uses the model + rules score (<name>.hybrid.summary.json from baselines.py)
- model names come from the file name (family table below), falling back to the GGUF header
- times use the median per record when the run recorded it (one record took 7.3 h when the PC slept)
- the reference machine's bandwidth only uses runs made on the most common CPU in the folders
"""
import argparse
import json
import re
import statistics
import sys
import time
from collections import Counter
from pathlib import Path

HERE = Path(__file__).resolve().parent.parent
PLAIN = re.compile(r"^(?P<stem>.+?)__(?P<bench>extraction|pii|summarization)__t(?P<threads>\d+)"
                   r"(?P<rescored>\.rescored)?\.summary\.json$")

# The three tasks, in everyday words. "threshold" = the quality a model needs to count as good enough.
TASKS = {
    "summarise": {"bench": "summarization", "label": "Summarise emails & PDFs", "metric": "ROUGE-Lsum",
                  "threshold": 0.25, "job": "summarise a 1-page article"},
    "extract": {"bench": "extraction", "label": "Pull info from documents", "metric": "relaxed pair F1",
                "threshold": 0.20, "job": "pull info from 1 document"},
    "redact": {"bench": "pii", "label": "Hide personal details", "metric": "F1 (model + rules)",
               "threshold": 0.70, "job": "hide personal details in 1 document"},
}

# file-name fragment -> family shown to users. More specific fragments first.
FAMILIES = [("qwen3", "Qwen3"), ("qwen2.5", "Qwen2.5"), ("qwen-2.5", "Qwen2.5"), ("qwen2", "Qwen2"),
            ("llama-3.2", "Llama 3.2"), ("llama-3.1", "Llama 3.1"), ("llama-3", "Llama 3"),
            ("gemma-3n", "Gemma 3n"), ("gemma-3", "Gemma 3"), ("gemma3", "Gemma 3"), ("gemma-2", "Gemma 2"),
            ("phi-4-mini", "Phi-4-mini"), ("phi-4", "Phi-4"), ("phi-3.5-mini", "Phi-3.5-mini"), ("phi-3", "Phi-3"),
            ("smollm3", "SmolLM3"), ("smollm2", "SmolLM2"), ("granite", "Granite"), ("ministral", "Ministral"),
            ("mistral", "Mistral"), ("deepseek-r1", "DeepSeek-R1"), ("olmo", "OLMo")]
KNOWN_SIZE = {"Phi-4-mini": 3.8, "Phi-3.5-mini": 3.8}   # names that carry no "<n>B" in the file name


def norm(name):
    """Name used to match a file on the user's PC to a catalogue entry."""
    return re.sub(r"[^a-z0-9]", "", name.lower().replace("gguf", ""))


def _gguf_meta(path):
    try:
        if not path or not Path(path).is_file():
            return {}
        sys.path.insert(0, str(HERE))
        from willitrun import gguf_reader
        return gguf_reader.read_metadata(path)
    except Exception:
        return {}


def describe(stem, model_path=None):
    """(name, params_b, quant) for a model file. Names match data/model_info.json, so a popular model that gets
    benchmarked replaces its "quality not tested" entry in Help me buy."""
    s = stem.lower()
    qm = re.search(r"(q\d[_-]k[_-][sml]|q\d[_-]\d|q8[_-]0|f16|bf16|iq\d[_-]\w+?)(?=$|[^a-z0-9])", s)
    quant = qm.group(1).upper().replace("-", "_") if qm else "?"
    fam = next(((frag, name) for frag, name in FAMILIES if frag in s), None)
    size = None
    if fam:
        rest = s.replace(fam[0], " ", 1)
        m = re.search(r"(?<![\d.])(\d+(?:\.\d+)?)b(?![a-z])", rest)
        size = float(m.group(1)) if m else KNOWN_SIZE.get(fam[1])
        if fam[1] in KNOWN_SIZE:
            return fam[1], size, quant
        if size:
            return f"{fam[1]} {size:g}B", size, quant
    meta = _gguf_meta(model_path)
    if meta.get("name"):
        label = meta.get("size_label") or ""
        name = meta["name"] if label.lower() in meta["name"].lower() else f"{meta['name']} {label}".strip()
        return name, size or meta.get("params_b"), meta.get("quant") or quant
    return (fam[1] if fam else stem), size, quant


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


def plain_runs(folder):
    """Plain runs in a folder: {(stem, bench): summary path}, preferring rescored versions."""
    runs = {}
    for f in sorted(Path(folder).glob("*.summary.json")):
        m = PLAIN.match(f.name)
        if not m:
            continue
        key = (m["stem"], m["bench"])
        if key not in runs or m["rescored"]:
            runs[key] = f
    return runs


def build(results=None, out=None, quiet=False):
    if results is None or isinstance(results, (str, Path)):
        results = [results or HERE.parent / "SLM_Bench" / "results" / "full_n200"]
    folders = [Path(r) for r in results]
    out = Path(out or HERE / "data" / "catalogue.json")
    models, speeds, envs = {}, [], []
    for folder in folders:
        for (stem, bench), f in plain_runs(folder).items():
            task = next((k for k, t in TASKS.items() if t["bench"] == bench), None)
            s = json.loads(f.read_text(encoding="utf-8"))
            if task is None or s.get("n") != 200 or s.get("seed", 42) != 42:
                continue
            if stem in models and task in models[stem]["quality"]:
                continue                                       # an earlier folder already has this run
            threads = PLAIN.match(f.name)["threads"]
            hyb = f.with_name(f"{stem}__{bench}__t{threads}.hybrid.summary.json")
            hybrid = json.loads(hyb.read_text(encoding="utf-8")) if task == "redact" and hyb.exists() else None
            name, params, quant = describe(stem, s.get("model"))
            mb = s.get("model_file_mb")
            m = models.setdefault(stem, {"id": norm(stem), "file": stem + ".gguf", "name": name, "params_b": params,
                                         "quant": quant, "file_mb": round(mb, 1) if mb else None,
                                         "match": [norm(stem)], "quality": {}, "measured": {}})
            m["quality"][task] = quality(task, s, hybrid)
            if (s.get("pipeline") or {}).get("no_think"):
                m["no_think"] = True
            sp, env = s["speed"], s.get("env") or {}
            m["measured"][task] = {"decode_tps": sp["decode_tokens_per_s"], "prefill_tps": sp["prefill_tokens_per_s"],
                                   "ttft_s": sp.get("median_ttft_s") or sp["mean_ttft_s"],
                                   "total_s": sp.get("median_total_s") or sp["mean_total_s"],
                                   "prompt_tokens": sp["mean_prompt_tokens"], "output_tokens": sp["mean_output_tokens"],
                                   "peak_rss_mb": s.get("peak_rss_mb"), "cpu": env.get("cpu"), "date": env.get("date")}
            envs.append(env)
            if mb and sp.get("decode_tokens_per_s") and sp.get("prefill_tokens_per_s"):
                speeds.append((env.get("cpu"), sp["decode_tokens_per_s"] * mb / 1024, sp["prefill_tokens_per_s"] * mb / 1024))
    if not models:
        raise SystemExit(f"No plain n=200 *.summary.json files found in {', '.join(map(str, folders))}")

    # the same name twice (e.g. two Qwen3 4B files): add what tells them apart
    names = Counter(m["name"] for m in models.values())
    for m in models.values():
        if names[m["name"]] > 1:
            parts = [t for t in re.split(r"[-_.]", m["file"][:-5])
                     if (t.isdigit() and len(t) == 4) or t.lower() in ("instruct", "thinking")]
            m["name"] += " " + (" ".join(parts) if parts else m["quant"])

    main_cpu = Counter(e.get("cpu") for e in envs).most_common(1)[0][0]
    env = next((e for e in envs if e.get("cpu") == main_cpu), {})
    ref = [x for x in speeds if x[0] == main_cpu] or speeds
    tasks = {}
    for k, t in TASKS.items():
        runs = [m["measured"][k] for m in models.values() if k in m["measured"]]
        tasks[k] = {**{x: t[x] for x in ("label", "metric", "threshold", "job")},
                    "prompt_tokens": round(statistics.mean(r["prompt_tokens"] for r in runs)) if runs else 400,
                    "output_tokens": round(statistics.mean(r["output_tokens"] for r in runs)) if runs else 120}
    cat = {
        "version": 2,
        "built": time.strftime("%Y-%m-%d %H:%M"),
        "source": f"SLM_Bench {', '.join(f.name for f in folders)}: 200 records per task, seed 42, greedy decoding",
        "reference_machine": {
            "name": "Reference laptop (AMD Ryzen, 8 cores, 16 GB)",
            "cpu": env.get("cpu"), "cores": env.get("physical_cores"), "ram_gb": round(env.get("ram_gb", 0)),
            # median of decode tok/s x file size: the machine's effective memory bandwidth (GB/s)
            "decode_gbps": round(statistics.median(x[1] for x in ref), 1),
            "prefill_gbps": round(statistics.median(x[2] for x in ref), 1),
        },
        "tasks": tasks,
        "models": sorted(models.values(), key=lambda m: (m["file_mb"] or 0)),
    }
    out.parent.mkdir(parents=True, exist_ok=True)
    tmp = out.with_suffix(".tmp")
    tmp.write_text(json.dumps(cat, indent=1), encoding="utf-8")
    tmp.replace(out)                                            # never leave a half-written catalogue
    if not quiet:
        print(f"Wrote {len(models)} models to {out}")
        print(f"Reference machine: decode {cat['reference_machine']['decode_gbps']} GB/s, "
              f"prefill {cat['reference_machine']['prefill_gbps']} GB/s")
    return cat


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--results", action="append",
                    help="results folder (repeat to merge several; the first one wins for a model and task)")
    ap.add_argument("--out", default=str(HERE / "data" / "catalogue.json"))
    a = ap.parse_args()
    build(a.results, a.out)


if __name__ == "__main__":
    main()
