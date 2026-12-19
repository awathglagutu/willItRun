# Will It Run?

Check whether a computer can run small AI models well, or find a PC that is "just right" for a task.
FYP 1 prototype: the interface and the light logic are real; the benchmark run itself is simulated.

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
| The test run (progress, live speed, results) | **Simulated**, labelled "Simulated test" everywhere |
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
  jobs.py               the test queue (simulated now; see the docstring for how to plug in SLM_Bench)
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
tools/build_catalogue.py   rebuilds catalogue.json from SLM_Bench\results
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

## Next step for FYP 2: make the test real

Replace the simulated steps in `_run()` in `willitrun/jobs.py` with calls into `SLM_Bench` (one model per process, like `run.py`):
speed check = `common.load_model` inside `common.PeakRSS()`, then three short `common.generate` calls per task using
each task module's `messages()`; quality check = `run.py --n 30 --seed 42` and read its summary. The interface,
predictions and catalogue do not need to change.
