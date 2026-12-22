"""Checks for the benchmark plumbing that need no model: names, which result files count, catalogue rebuild.

    python -m unittest discover tests
"""
import json
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "tools"))
import build_catalogue as bc  # noqa: E402


def summary(task, score, mb=1000.0, n=200, cpu="CPU-A", no_think=False):
    q = {"summarization": {"rougeLsum": {"mean": score, "ci95": [score - .01, score + .01]}, "rouge1": {"mean": score},
                           "structure_adherence_rate": 0.5},
         "extraction": {"relaxed_pair": {"f1": score}, "relaxed_pair_f1_ci95": [0, 1], "valid_json_rate": 1.0},
         "pii": {"valid_json_rate": 1.0, "STRICT (invalid output = nothing found)":
                 {"exact_text_and_category": {"f1": score}, "f1_ci95": [0, 1], "char_leakage_rate": 0.1}}}[task]
    return {"model": "x.gguf", "model_file_mb": mb, "task": task, "n": n, "seed": 42, "threads": 8,
            "pipeline": {"no_think": no_think}, "quality": q,
            "speed": {"decode_tokens_per_s": 20.0, "prefill_tokens_per_s": 100.0, "mean_ttft_s": 2.0, "mean_total_s": 99.0,
                      "median_total_s": 9.0, "mean_prompt_tokens": 400, "mean_output_tokens": 100},
            "peak_rss_mb": 1500, "env": {"cpu": cpu, "physical_cores": 8, "ram_gb": 16}}


class Names(unittest.TestCase):
    def test_existing_names_unchanged(self):
        self.assertEqual(bc.describe("Llama-3.2-1B-Instruct-Q4_K_M")[0], "Llama 3.2 1B")
        self.assertEqual(bc.describe("qwen-2.5-7B-instruct-gguf-Q4-K-M")[:2], ("Qwen2.5 7B", 7.0))
        self.assertEqual(bc.describe("qwen2.5-1.5b-instruct-q4_k_m")[0], "Qwen2.5 1.5B")

    def test_new_families(self):
        # the old rule called every Qwen "Qwen2.5" and could not size Phi-4-mini
        self.assertEqual(bc.describe("Qwen_Qwen3-1.7B-Q4_K_M")[0], "Qwen3 1.7B")
        self.assertEqual(bc.describe("google_gemma-3-4b-it-Q4_K_M")[0], "Gemma 3 4B")
        self.assertEqual(bc.describe("microsoft_Phi-4-mini-instruct-Q4_K_M")[:2], ("Phi-4-mini", 3.8))
        self.assertEqual(bc.describe("Meta-Llama-3.1-8B-Instruct-Q4_K_M")[0], "Llama 3.1 8B")

    def test_names_match_model_info(self):
        info = json.loads((ROOT / "data" / "model_info.json").read_text(encoding="utf-8"))
        stems = {"Gemma 3 1B": "google_gemma-3-1b-it-Q4_K_M", "Qwen3 1.7B": "Qwen_Qwen3-1.7B-Q4_K_M",
                 "Gemma 3 4B": "google_gemma-3-4b-it-Q4_K_M", "Phi-4-mini": "microsoft_Phi-4-mini-instruct-Q4_K_M",
                 "Qwen3 4B": "Qwen_Qwen3-4B-Q4_K_M", "Llama 3.1 8B": "Meta-Llama-3.1-8B-Instruct-Q4_K_M",
                 "Qwen3 8B": "Qwen_Qwen3-8B-Q4_K_M"}
        for m in info["models"]:
            self.assertEqual(bc.describe(stems[m["name"]])[0], m["name"])


class Catalogue(unittest.TestCase):
    def setUp(self):
        self.dir = Path(tempfile.mkdtemp())
        self.out = self.dir / "catalogue.json"

    def put(self, name, obj):
        (self.dir / name).write_text(json.dumps(obj), encoding="utf-8")

    def test_rules(self):
        st = "Qwen_Qwen3-1.7B-Q4_K_M"
        self.put(f"{st}__summarization__t8.summary.json", summary("summarization", 0.20))
        self.put(f"{st}__summarization__t8.rescored.summary.json", summary("summarization", 0.30))   # preferred
        self.put(f"{st}__extraction__t8.summary.json", summary("extraction", 0.25, no_think=True))
        self.put(f"{st}__extraction__t8__constrained.summary.json", summary("extraction", 0.99))  # not a plain run
        self.put(f"{st}__pii__t8.summary.json", summary("pii", 0.50))
        self.put(f"{st}__pii__t8.hybrid.summary.json", summary("pii", 0.80))                      # model + rules
        self.put("Other-1B-Q4_K_M__pii__t8.summary.json", summary("pii", 0.9, n=30))              # not n=200
        self.put("Llama-3.2-1B-Instruct-Q4_K_M__pii__t4.summary.json", summary("pii", 0.6, cpu="CPU-B", mb=3000))
        cat = bc.build([self.dir], self.out, quiet=True)
        m = {x["name"]: x for x in cat["models"]}
        self.assertEqual(set(m), {"Qwen3 1.7B", "Llama 3.2 1B"})
        q = m["Qwen3 1.7B"]
        self.assertAlmostEqual(q["quality"]["summarise"]["score"], 0.30)
        self.assertAlmostEqual(q["quality"]["extract"]["score"], 0.25)
        self.assertAlmostEqual(q["quality"]["redact"]["score"], 0.80)
        self.assertTrue(q["no_think"])
        self.assertEqual(q["measured"]["summarise"]["total_s"], 9.0)       # median, not the mean
        # reference bandwidth only from the most common CPU (CPU-A: 20 tok/s x 1000 MB)
        self.assertAlmostEqual(cat["reference_machine"]["decode_gbps"], round(20 * 1000 / 1024, 1))
        self.assertTrue(self.out.is_file() and not self.out.with_suffix(".tmp").exists())


class BenchPlumbing(unittest.TestCase):
    def test_done_detects_plain_runs_only(self):
        from willitrun import bench
        d = Path(tempfile.mkdtemp())
        (d / "M-1B-Q4_K_M__pii__t8.summary.json").write_text("{}")
        (d / "M-1B-Q4_K_M__extraction__t8__constrained.summary.json").write_text("{}")
        cfg = {"results": d}
        self.assertTrue(bench.done(cfg, "C:/models/M-1B-Q4_K_M.gguf", "redact"))
        self.assertFalse(bench.done(cfg, "C:/models/M-1B-Q4_K_M.gguf", "extract"))
        self.assertFalse(bench.done(cfg, "C:/models/M-1B-Q4_K_M.gguf", "summarise"))


if __name__ == "__main__":
    unittest.main()
