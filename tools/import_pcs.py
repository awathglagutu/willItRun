"""Copy the PC list from the research workbook into data/pcs.csv (the file the app reads).

    python tools\\import_pcs.py                         # finds ..\\Research\\PC_Specs_*.xlsx (or ..\\PC_Specs_*.xlsx)
    python tools\\import_pcs.py path\\to\\workbook.xlsx

Edit PCs in Excel only, then run this. Columns are found by their header text on the "PCs" sheet, so you can
move or add columns freely. Rows stop at the first empty ID. Needs openpyxl (pip install openpyxl).
Optional extra column you can add in Excel: "Image" (a file name in Images\\PcLaptop to override the automatic match).
"""
import csv
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "data" / "pcs.csv"

FIELDS = {  # csv column -> header text on the PCs sheet (start of the header is enough)
    "id": "ID", "type": "Type", "brand": "Brand", "model": "Model", "sku": "SKU", "price_rm": "Price (RM)",
    "price_type": "Price type", "price_checked": "Price checked", "cpu": "Processor", "cores": "Cores",
    "threads": "Threads", "ram_gb": "RAM (GB)", "mem_type": "Memory type", "mem_mts": "Memory speed",
    "ram_layout": "How the RAM is fitted", "bus_bits": "Bus width", "upgradeable": "Upgradeable",
    "confidence": "Confidence", "notes": "Notes", "sources": "Sources", "image": "Image",
}
NUMERIC = {"price_rm", "cores", "threads", "ram_gb", "mem_mts", "bus_bits"}


def find_workbook():
    if len(sys.argv) > 1:
        return Path(sys.argv[1])
    for folder in (ROOT.parent / "Research", ROOT.parent, ROOT / "data"):
        found = sorted(folder.glob("PC_Specs_*.xlsx"), key=lambda p: p.stat().st_mtime, reverse=True)
        found = [p for p in found if not p.name.startswith("~$")]
        if found:
            return found[0]
    raise SystemExit("No PC_Specs_*.xlsx found. Pass the path: python tools\\import_pcs.py <workbook>")


def platform(cpu):
    c = cpu.lower()
    if "apple" in c:
        return "mac"
    if "snapdragon" in c or "qualcomm" in c:
        return "arm"
    return "x86"


def main():
    try:
        from openpyxl import load_workbook
    except ImportError:
        raise SystemExit("This tool needs openpyxl: pip install openpyxl")
    path = find_workbook()
    wb = load_workbook(path, data_only=True, read_only=True)
    ws = wb["PCs"]
    rows = list(ws.iter_rows(values_only=True))
    hdr_i = next(i for i, r in enumerate(rows) if r and r[0] == "ID")
    header = [str(h or "").strip() for h in rows[hdr_i]]
    col = {}
    for key, text in FIELDS.items():
        for j, h in enumerate(header):
            if h.lower().startswith(text.lower()):
                col[key] = j
                break
    missing = [k for k in FIELDS if k not in col and k != "image"]
    if missing:
        raise SystemExit(f"Columns not found on the PCs sheet: {missing}")

    urls = {}
    if "Sources" in wb.sheetnames:
        for r in wb["Sources"].iter_rows(values_only=True):
            if r and isinstance(r[0], str) and re.fullmatch(r"S\d+", r[0]):
                urls[r[0]] = (r[1] or "", r[2] or "")

    out = []
    for r in rows[hdr_i + 1:]:
        if not r or not r[col["id"]]:
            break
        rec = {}
        for key, j in col.items():
            v = r[j]
            if key in NUMERIC:
                v = int(round(float(v))) if v not in (None, "") else ""
            rec[key] = "" if v is None else str(v).strip() if not isinstance(v, int) else v
        rec["platform"] = platform(rec["cpu"])
        ids = [s.strip() for s in re.split(r"[;,]", str(rec.get("sources", ""))) if s.strip()]
        rec["source_links"] = " | ".join(f"{urls[s][0]} :: {urls[s][1]}" for s in ids if s in urls)
        out.append(rec)

    fields = list(FIELDS) + ["platform", "source_links"]
    OUT.parent.mkdir(parents=True, exist_ok=True)
    with open(OUT, "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=fields)
        w.writeheader()
        for rec in out:
            w.writerow({k: rec.get(k, "") for k in fields})
    print(f"Imported {len(out)} PCs from {path.name} into {OUT}")


if __name__ == "__main__":
    main()
