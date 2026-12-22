"""Checks for the Help me buy engine, using cases the research data already proves.

    python -m unittest discover tests
"""
import unittest

from willitrun import analysis, buy, models

CAT = analysis.load_json("catalogue.json")
ALL = ["summarise", "extract", "redact"]


def run(tasks, budget=4500, kind="laptop", other=False):
    r = buy.recommend(tasks, budget, kind, other, CAT)
    return r, {v["id"]: v for v in r["all"]}


class BuyEngine(unittest.TestCase):
    def test_single_stick_has_half_the_bandwidth(self):
        _, pcs = run(ALL, kind="any")
        self.assertAlmostEqual(pcs["D05"]["spec_gbps"], 2 * pcs["D04"]["spec_gbps"])
        self.assertAlmostEqual(pcs["L07"]["spec_gbps"], 2 * pcs["L06"]["spec_gbps"])

    def test_same_price_faster_memory_wins(self):
        # MSI Modern A14 (1 stick) vs HP OmniBook 5 (LPDDR5X-7500): same CPU, same RM3,499
        r, pcs = run(ALL)
        self.assertGreater(pcs["L11"]["eff_gbps"], 2.5 * pcs["L10"]["eff_gbps"])
        avoid = {a["id"]: a["better_id"] for a in r["avoid"]}
        self.assertIn("L10", avoid)

    def test_two_sticks_beat_one_for_a_small_extra_cost(self):
        r, _ = run(["extract"], budget=6000, kind="desktop")
        just = next(o["id"] for o in r["options"] if o["tier"] == "just_right")
        self.assertEqual(just, "D05")  # not D04, which is only RM125 cheaper

    def test_same_memory_pricier_cpu_is_avoided(self):
        r, _ = run(ALL, budget=10000)
        self.assertIn("L18", {a["id"] for a in r["avoid"]})

    def test_8gb_machines_never_get_the_7b_model(self):
        _, pcs = run(ALL, kind="any", other=True)
        for v in pcs.values():
            if v["ram_gb"] <= 8:
                for t in v["tasks"].values():
                    self.assertNotEqual(t.get("model"), "Qwen2.5 7B", v["id"])

    def test_just_right_respects_budget_when_possible(self):
        for budget in (2000, 3000, 4500, 6000):
            r, pcs = run(ALL, budget=budget)
            just = next(o["id"] for o in r["options"] if o["tier"] == "just_right")
            if any(v["price_rm"] <= budget and v["rank"] >= 1 for v in pcs.values()):
                self.assertLessEqual(pcs[just]["price_rm"], budget, budget)

    def test_weakest_task_decides(self):
        _, one = run(["summarise"])
        _, three = run(ALL)
        for pid in one:
            self.assertLessEqual(three[pid]["rank"], one[pid]["rank"], pid)

    def test_mac_and_arm_hidden_by_default(self):
        r, pcs = run(ALL)
        self.assertNotIn("L13", pcs)
        self.assertNotIn("L12", pcs)
        self.assertEqual(r["hidden_other"], 2)
        _, pcs2 = run(ALL, other=True)
        self.assertIn("L13", pcs2)

    def test_quality_levels_are_rounded(self):
        # within 4% of the best tested model is "top": 200 documents cannot separate closer models
        self.assertEqual(buy.quality_level(0.28, 0.29, 0.25), 3)
        self.assertEqual(buy.quality_level(0.27, 0.29, 0.25), 2)
        self.assertEqual(buy.quality_level(0.25, 0.29, 0.25), 1)
        self.assertEqual(buy.quality_level(0.19, 0.23, 0.20), 0)

    def test_accuracy_preference_never_lowers_quality(self):
        r_speed = buy.recommend(ALL, 4500, "any", False, CAT, prefer="speed")
        r_acc = buy.recommend(ALL, 4500, "any", False, CAT, prefer="quality")
        acc = {v["id"]: v for v in r_acc["all"]}
        for v in r_speed["all"]:
            for k in ALL:
                a, b = v["tasks"][k], acc[v["id"]]["tasks"][k]
                if a["rank"] >= 2 and b["rank"] >= 2:
                    self.assertGreaterEqual(b["q_level"], a["q_level"], (v["id"], k))
                    self.assertLessEqual(b["job_s"], 120)

    def test_alternative_names_a_real_trade_off(self):
        _, pcs = run(ALL, kind="any")
        for v in pcs.values():
            for t in v["tasks"].values():
                if t.get("alt"):
                    self.assertNotEqual(t["alt"]["q_level"], t["q_level"])
                    self.assertGreater(t["alt"]["job_s"], t["job_s"])   # speed preference: the alternative is slower

    def test_ladder_steps_get_better_and_pricier(self):
        r, _ = run(ALL, kind="any")
        self.assertEqual([row["key"] for row in r["ladder"]], ALL)
        for row in r["ladder"]:
            lv = [st["level"] for st in row["steps"]]
            price = [st["price_rm"] for st in row["steps"]]
            self.assertEqual(lv, sorted(set(lv)))
            self.assertEqual(price, sorted(price))
            for st in row["steps"]:
                if st.get("quick_pc"):
                    self.assertLessEqual(st["quick_pc"]["job_s"], 30)

    def test_chosen_models_have_no_quality_ladder(self):
        chosen = [m for m in models.pool(CAT, []) if m["tested"]][:1]
        r = buy.recommend(["summarise"], 4500, "laptop", False, CAT, None, chosen)
        self.assertIsNone(r["ladder"])

    def test_speed_ranges_are_ordered(self):
        _, pcs = run(ALL, kind="any")
        for v in pcs.values():
            for t in v["tasks"].values():
                if t.get("job_range"):
                    self.assertLessEqual(t["job_range"][0], t["job_range"][1])
                    self.assertLessEqual(t["words_range"][0], t["words_range"][1])


if __name__ == "__main__":
    unittest.main()


from willitrun import models as model_pool

POOL = model_pool.pool(CAT, [])
NAME = {m["name"]: m for m in POOL}


def run_models(names, tasks=("summarise",), budget=4500, kind="laptop"):
    chosen = [NAME[n] for n in names]
    r = buy.recommend(list(tasks), budget, kind, False, CAT, None, chosen)
    return r, {v["id"]: v for v in r["all"]}


class ChosenModels(unittest.TestCase):
    def test_pool_has_tested_and_untested(self):
        self.assertEqual(sum(m["tested"] for m in POOL), len(CAT["models"]))
        self.assertTrue(any(not m["tested"] for m in POOL))
        for m in POOL:
            if not m["tested"]:
                self.assertEqual(m["quality"], {}, m["name"])  # quality is never guessed

    def test_untested_reference_is_separate_from_quality(self):
        phi = NAME["Phi-4-mini"]
        self.assertIsNotNone(phi["reference"]["url"])
        self.assertEqual(phi["quality"], {})

    def test_7b_needs_more_than_8gb(self):
        _, pcs = run_models(["Qwen2.5 7B"])
        for v in pcs.values():
            if v["ram_gb"] <= 8:
                self.assertEqual(v["rank"], 0, v["id"])

    def test_every_model_must_run(self):
        _, one = run_models(["Llama 3.2 1B"])
        _, two = run_models(["Llama 3.2 1B", "Qwen2.5 7B"])
        for pid in one:
            self.assertLessEqual(two[pid]["rank"], one[pid]["rank"], pid)

    def test_untested_model_judged_on_fit_and_speed(self):
        r, pcs = run_models(["Phi-4-mini"])
        self.assertEqual(r["mode"]["untested"], ["Phi-4-mini"])
        self.assertTrue(any(v["rank"] == 3 for v in pcs.values()))

    def test_warning_when_no_chosen_model_passes_a_task(self):
        r, _ = run_models(["Llama 3.2 1B"], tasks=("extract",))
        self.assertTrue(any("None of your models passed" in n for n in r["mode"]["quality_notes"]))
        r2, _ = run_models(["Llama 3.2 1B", "Qwen2.5 7B"], tasks=("summarise", "extract"))
        self.assertEqual(r2["mode"]["quality_notes"], [])

    def test_no_models_means_auto(self):
        r = buy.recommend(["summarise"], 4500, "laptop", False, CAT, None, [])
        self.assertEqual(r["mode"]["kind"], "auto")
