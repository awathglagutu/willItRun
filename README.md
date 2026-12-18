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
| Help me buy: PC list and prices | Formula is real; prices in `data/pcs.csv` are **samples** |
| Cost comparison | Formula with editable assumptions in `data/costs.json` |

Every number in the interface carries a badge: *Measured on your PC*, *Simulated test*, *From test lab* or *Predicted*.

## The two ideas the app is built on

1. **Quality belongs to the model file, speed belongs to the PC.** The same GGUF with greedy decoding gives
   (almost) the same answers on any PC, so quality is measured once (`data/catalogue.json`). Only speed and
   memory need measuring on each PC, which takes minutes, not days.
2. **One number predicts speed for every model.** In your study, decode speed × file size was 21–25 GB/s for
   all five models. That is the PC's effective memory bandwidth. So:
   `tokens/s ≈ bandwidth ÷ file size`. For a PC never tested (Help me buy):
   `bandwidth ≈ memory MT/s × 8 × 2 channels ÷ 1000 × efficiency` (`data/calibration.json`).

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
  buy.py                Help me buy: evaluates every PC in pcs.csv and picks three options
  settings.py           your folders, added files and last test (data/settings.json)
data/
  catalogue.json        quality + reference speeds, built from SLM_Bench results
  calibration.json      efficiency factor + machines for "Your PC vs other PCs"
  pcs.csv               sample PC list with sample prices
  costs.json            assumptions for the electricity vs subscription comparison
tools/build_catalogue.py   rebuilds catalogue.json from SLM_Bench\results
web/                    the interface (HTML, CSS, JavaScript, SVG charts; no build step)
```

## Keeping the data up to date

- **New model benchmarked with SLM_Bench?** Run `python tools\build_catalogue.py` (or point `--results` at another
  results folder). Every `*.summary.json` becomes a test-lab entry.
- **Tested a friend's PC?** Add it to `machines` in `data/calibration.json` (`decode_gbps` = median of decode tok/s × file
  size in GB), and set `efficiency` to the median of measured ÷ spec-sheet bandwidth across your machines.
- **Real prices?** Edit `data/pcs.csv`.

## Next step for FYP 2: make the test real

Replace the simulated steps in `_run()` in `willitrun/jobs.py` with calls into `SLM_Bench` (one model per process, like `run.py`):
speed check = `common.load_model` inside `common.PeakRSS()`, then three short `common.generate` calls per task using
each task module's `messages()`; quality check = `run.py --n 30 --seed 42` and read its summary. The interface,
predictions and catalogue do not need to change.
