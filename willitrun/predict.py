"""The rules that turn a few measurements into answers for any model on any PC.

Key finding from the SLM_Bench study: on one machine, decode speed x model file size is almost constant
(21-25 GB/s on the reference laptop for all five models). That product is the machine's *effective memory
bandwidth*. So one short probe of one model predicts every other model's speed on that PC:

    decode tokens/s  ~= effective bandwidth (GB/s) / model file size (GB)
    prefill tokens/s ~= prefill constant (GB/s)   / model file size (GB)

For a PC we have never measured (Help me buy), effective bandwidth = spec-sheet bandwidth x EFFICIENCY.
EFFICIENCY is calibrated from machines you have actually tested (data/calibration.json).
"""
import json
from pathlib import Path

DATA = Path(__file__).resolve().parent.parent / "data"

READING_TPS = 5.5          # ~4 words/s, a comfortable reading speed
GREEN_SECONDS = 30         # a job finished within this feels fine
AMBER_SECONDS = 120        # above this it is too slow to be practical
RAM_OVERHEAD_GB = 0.45     # compute buffers + runtime, from peak RSS in the study
DEFAULT_KV_MB = 300        # used when a file's metadata does not give the KV cache size


def calibration():
    p = DATA / "calibration.json"
    return json.loads(p.read_text(encoding="utf-8")) if p.exists() else {"efficiency": 0.35, "machines": []}


def size_gb(file_mb):
    return file_mb / 1024


def ram_need_gb(file_mb, kv_mb=None):
    return round(size_gb(file_mb) + (kv_mb or DEFAULT_KV_MB) / 1024 + RAM_OVERHEAD_GB, 2)


def machine_profile(hw, catalogue, probe=None):
    """Effective bandwidths for this PC, and where they came from."""
    ref = catalogue["reference_machine"]
    cal = calibration()
    if probe:  # from a (simulated or real) speed check on this PC
        return {"decode_gbps": probe["decode_gbps"], "prefill_gbps": probe["prefill_gbps"],
                "source": probe.get("source", "measured")}
    if hw.get("theoretical_gbps"):
        decode = hw["theoretical_gbps"] * cal["efficiency"]
    else:
        decode = ref["decode_gbps"]  # no memory speed reported: assume a machine like the reference laptop
    cores_ratio = (hw.get("cores") or ref.get("cores") or 8) / (ref.get("cores") or 8)
    return {"decode_gbps": round(decode, 1), "prefill_gbps": round(ref["prefill_gbps"] * cores_ratio, 1),
            "source": "estimated"}


def speed(file_mb, profile, task):
    """Predicted speed and time for one job of this task."""
    gb = size_gb(file_mb)
    dec = profile["decode_gbps"] / gb
    pre = profile["prefill_gbps"] / gb
    ttft = task["prompt_tokens"] / pre
    total = ttft + task["output_tokens"] / dec
    return {"decode_tps": round(dec, 1), "prefill_tps": round(pre, 1), "ttft_s": round(ttft, 1),
            "job_s": round(total, 1)}


def job_seconds(ttft_s, decode_tps, typical_tokens, measured_total_s=None, measured_tokens=None, capped=False):
    """Seconds for one real job, from a speed check.
    The check stops answers early (speedcheck.py --max-tokens). If no answer was stopped, the model's own
    answer length was measured, so the measured time is the real job time. If answers were stopped, the real
    answer is at least that long: use the typical answer length for the task (or the measured length if it
    was longer) at the measured writing speed."""
    if measured_total_s and not capped:
        return measured_total_s
    tokens = max(typical_tokens or 0, measured_tokens or 0)
    return (ttft_s or 0) + tokens / decode_tps


def speed_words(tps):
    if tps >= 10:
        return "Faster than you can read"
    if tps >= READING_TPS:
        return "About as fast as you read"
    return "Slower than you read"


def fit(need_gb, free_gb):
    if need_gb > free_gb:
        return "no"
    if need_gb > free_gb * 0.8:
        return "tight"
    return "yes"


def score(quality, best_quality, job_s):
    """0-100 for charts: 60% quality (relative to the best model) + 40% speed."""
    q = min(1.0, quality / best_quality) if best_quality else 0
    s = max(0.0, min(1.0, (AMBER_SECONDS - job_s) / (AMBER_SECONDS - 10)))
    return round(100 * (0.6 * q + 0.4 * s))


def estimate_test_seconds(file_mb, profile, tasks, mode, samples=30, k=1, max_tokens=96):
    """How long a REAL test would take (shown before starting). Mirrors what speedcheck.py does:
    start Python, load the model into RAM, a tiny warm-up, then k requests per task, each stopped
    after max_tokens (or earlier, when a typical answer is shorter)."""
    gb = size_gb(file_mb)
    t = 6 + 4 * gb  # start Python + llama_cpp, load the model from disk into RAM
    t += 1          # warm-up
    for task in tasks:
        sp = speed(file_mb, profile, task)
        t += k * (sp["ttft_s"] + min(max_tokens, task["output_tokens"]) / sp["decode_tps"])
        if mode == "quality":
            t += samples * sp["job_s"]
    return round(t)
