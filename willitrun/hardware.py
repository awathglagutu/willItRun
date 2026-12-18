"""Detect this computer's specs: processor, cores, RAM, memory speed, OS.

Only standard library + psutil (already used by SLM_Bench). On Windows the CPU name and memory speed
come from PowerShell (CIM); on other systems the values are read where possible and left None otherwise.
"""
import json
import os
import platform
import subprocess

try:
    import psutil
except ImportError:  # the app still runs, with fewer numbers
    psutil = None


def _powershell(cmd):
    try:
        out = subprocess.run(["powershell", "-NoProfile", "-Command", cmd], capture_output=True, text=True,
                             timeout=15, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        return out.stdout.strip()
    except Exception:
        return ""


def _windows_details():
    raw = _powershell(
        "$c = Get-CimInstance Win32_Processor | Select-Object -First 1 Name,NumberOfCores,NumberOfLogicalProcessors,MaxClockSpeed;"
        "$m = @(Get-CimInstance Win32_PhysicalMemory | Select-Object Capacity,Speed,ConfiguredClockSpeed,SMBIOSMemoryType,DeviceLocator);"
        "[pscustomobject]@{cpu=$c; mem=$m} | ConvertTo-Json -Depth 4 -Compress")
    try:
        d = json.loads(raw)
    except Exception:
        return {}
    cpu = d.get("cpu") or {}
    mem = d.get("mem") or []
    if isinstance(mem, dict):
        mem = [mem]
    speeds = [m.get("ConfiguredClockSpeed") or m.get("Speed") for m in mem if (m.get("ConfiguredClockSpeed") or m.get("Speed"))]
    # SMBIOS memory type codes: 26 DDR4, 34 DDR5, 35 LPDDR5, 30 LPDDR4
    types = {24: "DDR3", 26: "DDR4", 27: "LPDDR", 28: "LPDDR2", 29: "LPDDR3", 30: "LPDDR4", 34: "DDR5", 35: "LPDDR5"}
    mtype = types.get(mem[0].get("SMBIOSMemoryType")) if mem else None
    return {"cpu_name": (cpu.get("Name") or "").strip() or None,
            "cores": cpu.get("NumberOfCores"), "threads": cpu.get("NumberOfLogicalProcessors"),
            "max_ghz": round(cpu["MaxClockSpeed"] / 1000, 1) if cpu.get("MaxClockSpeed") else None,
            "mem_mts": max(speeds) if speeds else None, "mem_modules": len(mem), "mem_type": mtype}


def _linux_cpu_name():
    try:
        for line in open("/proc/cpuinfo", encoding="utf-8"):
            if line.startswith("model name"):
                return line.split(":", 1)[1].strip()
    except OSError:
        pass
    return None


def theoretical_bandwidth_gbps(mem_mts, channels=2):
    """Peak memory bandwidth from the spec sheet: transfers/s x 8 bytes x channels."""
    if not mem_mts:
        return None
    return round(mem_mts * 8 * channels / 1000, 1)


def detect():
    info = {"os": f"{platform.system()} {platform.release()}", "cpu_name": None, "cores": os.cpu_count(),
            "threads": os.cpu_count(), "max_ghz": None, "mem_mts": None, "mem_modules": None, "mem_type": None}
    if platform.system() == "Windows":
        info.update({k: v for k, v in _windows_details().items() if v})
        if platform.release() == "10" and platform.version().split(".")[-1].isdigit() \
                and int(platform.version().split(".")[-1]) >= 22000:
            info["os"] = "Windows 11"
    else:
        info["cpu_name"] = _linux_cpu_name() or platform.processor() or None
    if psutil:
        vm = psutil.virtual_memory()
        info["ram_gb"] = round(vm.total / 2**30, 1)
        info["ram_free_gb"] = round(vm.available / 2**30, 1)
        info["ram_used_by_others_gb"] = round((vm.total - vm.available) / 2**30, 1)
        info["cores"] = psutil.cpu_count(logical=False) or info["cores"]
        info["threads"] = psutil.cpu_count(logical=True) or info["threads"]
    else:
        info["ram_gb"] = info["ram_free_gb"] = info["ram_used_by_others_gb"] = None
    info["cpu_name"] = info["cpu_name"] or platform.processor() or "Unknown processor"
    # soldered laptop memory often reports one "module"; consumer PCs run dual channel either way
    info["theoretical_gbps"] = theoretical_bandwidth_gbps(info.get("mem_mts"), 2)
    return info


if __name__ == "__main__":
    print(json.dumps(detect(), indent=1))
