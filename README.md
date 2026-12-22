# Will It Run?

Check whether a computer can run small AI models well, or find a PC that is "just right" for a task.
The tests run your SLM_Bench scripts for real when they are found next to this folder; otherwise they are
simulated and labelled that way.

## Start it

Double-click `start.bat`, or in this folder:

```
pip install psutil
python app.py
```

Your browser opens at `http://127.0.0.1:8765`. Close the black window (or press Ctrl+C) to stop it.
The app only listens on this computer.

## What is real and what is simulated

| Part | Status |
|---|---|
| Hardware detection (CPU, cores, RAM, free RAM, memory speed) | Real (psutil + PowerShell) |
| Finding models: llama.cpp, LM Studio, Ollama folders, folders and files you add | Real |
| Reading each GGUF file's header (architecture, quantisation, parameters, KV cache) | Real, no model is loaded |
| "Fits in memory" check before anything runs | Real |
| Quality scores in the "test lab" | Real: your SLM_Bench study, 200 records per task |
| Speed predictions (the bandwidth rule) | Real formula, calibrated on your study |
| Estimated test time shown before starting | Real formula |
| The test run (progress, live speed, results) | **Real** with SLM_Bench + llama-cpp-python (see below); simulated and labelled if they are missing |
| Quality table after a test | Real: rebuilt from SLM_Bench results after every quality run |
| Help me buy: PC list and prices | Real: 26 PCs researched from Malaysian stores (Dec 2026), imported from the Excel workbook |
| Cost comparison | Formula with editable assumptions in `data/costs.json` |

Every number in the interface carries a badge: *Measured on your PC*, *Simulated test*, *From test lab* or *Predicted*.

## The two ideas the app is built on

1. **Quality belongs to the model file, speed belongs to the PC.** The same GGUF with greedy decoding gives
   (almost) the same answers on any PC, so quality is measured once (`data/catalogue.json`). Only speed and
   memory need measuring on each PC, which takes minutes, not days.
2. **One number predicts speed for every model.** In your study, decode speed × file size was 21–25 GB/s for
   all five models. That is the PC's effective memory bandwidth. So:
   `tokens/s ≈ bandwidth ÷ file size`. For a PC never tested (Help me buy):
   `bandwidth ≈ memory MT/s × bus width (64 = 1 stick, 128 = 2 sticks, 256 = Ryzen AI Max) ÷ 8000 × efficiency`
   (`data/calibration.json`). Memory layout matters as much as the CPU: one stick halves AI speed.

## How Help me buy decides

1. For every PC and every task you ticked, pick the best model that fits in RAM: quick enough first
   (a job in 30 s or less), then the most accurate.
2. Give each task a level: *runs well* (≤30 s per job), *works, but slowly* (≤120 s), *not accurate enough*, *won't fit*.
   With several tasks, the **weakest task decides** the PC's level.
3. **Just right** = the cheapest PC at the best level your budget can reach. PCs whose level could change with the
   efficiency range (0.25–0.40) are "borderline" and only picked if nothing safer is there. A PC within 5% of the price
   with a clearly higher score wins the tie (this is why 2 sticks beat 1 stick for RM125 more).
4. Also shown: **Budget** (cheapest that still works), **Overkill** (what more money buys, often nothing),
   **Stretch** (the next level up if it is just over budget), **Avoid** (another PC costs the same or less and does as
   well or better), **Upgrade tips** (add a second RAM stick; stick prices in `data/upgrades.json`) and
   **Your PC** (whether you need to buy anything at all).
5. **Choose models myself** (optional, step 4 on the page): opens a model picker that shows our benchmark as a grid
   (model × task, green = passes the task's pass mark, with the pass mark drawn on each bar), badges such as
   "Best at pulling info", RAM needed and the smallest PC size that fits. With chosen models, a PC must fit **every**
   chosen model and run each of your tasks in time; quality is not part of the verdict because the user saw it in the
   picker. A warning appears when none of the chosen models passed one of your tasks.
   - **Untested models** (in "More models · quality not tested"): popular models from `data/model_info.json` and any
     GGUF file found in "My models" that is not in the test lab. Speed and RAM are predicted from the file size, the
     same way as for tested models. Quality is never guessed. The "General quiz" column (MMLU, as reported by the
     model makers, with a source link) is shown as a labelled reference only and never used in a verdict.
   - To give an untested model a real score: benchmark it with SLM_Bench and run `tools\build_catalogue.py`.
6. Mac and ARM laptops are hidden by default (switch "Include Mac and ARM laptops"), because the test models
   were measured on Windows x86 with llama.cpp.

## Folder layout

```
app.py                  local web server + JSON API
willitrun/
  hardware.py           detects this PC's specs
  gguf_reader.py        reads GGUF metadata without loading the model
  library.py            "My models": scans folders, adds files, matches files to the catalogue
  predict.py            the prediction rules (speed, memory fit, scores, test time)
  analysis.py           builds the Results screen data
  jobs.py               the test queue: real (bench.py) or simulated
  bench.py              runs SLM_Bench (prepare_data, speedcheck, run.py, pii-hybrid) and rebuilds the outputs
  buy.py                Help me buy: levels, Just right / Budget / Overkill / Stretch, Avoid, Upgrade tips
  models.py             the model list for the picker: tested + popular untested + GGUF files on this PC
  images.py             matches PC and CPU pictures in Images\ to the PC list
  settings.py           your folders, added files and last test (data/settings.json)
data/
  catalogue.json        quality + reference speeds, built from SLM_Bench results
  calibration.json      efficiency factor + machines for "Your PC vs other PCs"
  pcs.csv               researched PC list (generated by tools/import_pcs.py, do not edit by hand)
  upgrades.json         RAM stick prices for upgrade tips
  model_info.json       untested popular models (Q4_K_M file sizes) + makers' MMLU scores with sources
  costs.json            assumptions for the electricity vs subscription comparison
tools/build_catalogue.py   rebuilds catalogue.json from SLM_Bench\results (the app calls it after a test)
tools/import_pcs.py        rebuilds pcs.csv from the PC_Specs Excel workbook
tests/test_buy.py          checks for the Help me buy engine (python -m unittest discover tests)
Images/PcLaptop, Images/Processor   pictures, file name = model name / CPU family
web/                    the interface (HTML, CSS, JavaScript, SVG charts; no build step)
```

## Keeping the data up to date

- **New model benchmarked with SLM_Bench?** Run `python tools\build_catalogue.py` (or point `--results` at another
  results folder). Every `*.summary.json` becomes a test-lab entry.
- **Tested a friend's PC?** Add it to `machines` in `data/calibration.json` (`decode_gbps` = median of decode tok/s × file
  size in GB), and set `efficiency` to the median of measured ÷ spec-sheet bandwidth across your machines.
- **New prices or PCs?** Edit the `PCs` sheet of `Research\PC_Specs_Research_Malaysia_Dec2026.xlsx`, save and close it, then run
  `pip install openpyxl` (once) and `python tools\import_pcs.py`. Restart the app.
  The importer finds columns by their header text, so you can reorder columns. Mark Mac and ARM rows in the
  CPU column (Apple M…, Snapdragon…) and they go behind the switch automatically.
- **New picture?** Save it in `Images\PcLaptop` named exactly like the Model column without the brand (e.g. `Aspire Lite 15.webp`),
  or in `Images\Processor` named by CPU family (e.g. `AMD Ryzen 5.png`). No match shows a plain icon.
- **Changed the engine?** Run `python -m unittest discover tests`.

## Real benchmarks (Check my PC)

The app finds `..\SLM_Bench` and `..\SLM_Datasets` next to this folder and uses the Python that has
llama-cpp-python (SLM_Bench's `.venv` if there is one, otherwise the Python that runs the app). Step 4 of
Check my PC says whether everything was found, and what to install if not.

- **Speed check**: `speedcheck.py`, 3 real requests per task. Speed and memory on this PC, about a minute
  per model. Updates "Your PC" everywhere, including Help me buy.
- **Speed + quality check**: also runs `run.py` (200 records per task, seed 42, the same settings as the study)
  for every chosen model and task that has no result yet in `SLM_Bench\results\full_n200`. For
  "Hide personal details" it then runs `baselines.py pii-hybrid` (model + rules). Then the quality table
  (`data\catalogue.json`) and `results\full_n200\table.csv` are rebuilt automatically, so the new model
  appears with measured quality on every screen and moves to the tested list in Help me buy's model picker.
- Results are written next to the study's own files, in the same format; `run_log.txt` gets a line per run.
- The first run prepares the test data once (`SLM_Bench\data_cache`).
- Windows is kept awake while a test runs. Cancel stops the current step; finished models and tasks are kept.
  A model that fails (for example a chat template llama-cpp-python cannot read) is reported and skipped.
- Models found in `C:\llama.cpp\models` show up in Check my PC automatically. In Help me buy's model picker,
  untested models on this PC have a "Benchmark it on this PC" link.
- "Update quality table" (step 4) rebuilds the table from every result in the folder, e.g. after a manual
  `run.py` or `rescore.py`.

Override paths in `data\settings.json`:
`"bench": {"dir": "...", "datasets": "...", "python": "...", "results": "...", "threads": 8}`.
