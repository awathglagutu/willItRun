"""Read a GGUF file's header (metadata only, no weights): architecture, name, quantisation, context length.

This is what lets the app check whether a model fits in RAM *before* loading it. Standard library only.
GGUF layout: magic "GGUF", version (u32), tensor count (u64), metadata count (u64), then key/value pairs.
"""
import struct
from pathlib import Path

_SCALAR = {0: "<B", 1: "<b", 2: "<H", 3: "<h", 4: "<I", 5: "<i", 6: "<f", 7: "<?", 10: "<Q", 11: "<q", 12: "<d"}

# general.file_type -> quantisation name, with approximate bits per weight (used to estimate parameter count)
FILE_TYPES = {0: ("F32", 32), 1: ("F16", 16), 2: ("Q4_0", 4.55), 3: ("Q4_1", 5.0), 7: ("Q8_0", 8.5),
              8: ("Q5_0", 5.5), 9: ("Q5_1", 6.0), 10: ("Q2_K", 3.0), 11: ("Q3_K_S", 3.5), 12: ("Q3_K_M", 3.9),
              13: ("Q3_K_L", 4.3), 14: ("Q4_K_S", 4.6), 15: ("Q4_K_M", 4.85), 16: ("Q5_K_S", 5.5),
              17: ("Q5_K_M", 5.7), 18: ("Q6_K", 6.6), 19: ("IQ2_XXS", 2.1), 20: ("IQ2_XS", 2.3),
              23: ("IQ3_XXS", 3.1), 24: ("IQ1_S", 1.6), 25: ("IQ4_NL", 4.5), 26: ("IQ3_S", 3.4),
              28: ("IQ4_XS", 4.3), 32: ("BF16", 16)}

WANTED_SUFFIXES = (".context_length", ".block_count", ".embedding_length", ".attention.head_count",
                   ".attention.head_count_kv")


class _Reader:
    def __init__(self, f):
        self.f = f

    def unpack(self, fmt):
        n = struct.calcsize(fmt)
        b = self.f.read(n)
        if len(b) != n:
            raise ValueError("file ends early")
        return struct.unpack(fmt, b)[0]

    def string(self):
        n = self.unpack("<Q")
        if n > 1 << 24:
            raise ValueError("bad string length")
        return self.f.read(n).decode("utf-8", "replace")

    def value(self, vtype, keep=True):
        if vtype in _SCALAR:
            return self.unpack(_SCALAR[vtype])
        if vtype == 8:
            return self.string()
        if vtype == 9:  # array: skip it (tokenizer vocabularies are huge)
            itype, n = self.unpack("<I"), self.unpack("<Q")
            if itype in _SCALAR:
                self.f.seek(struct.calcsize(_SCALAR[itype]) * n, 1)
            else:
                for _ in range(n):
                    self.value(itype, keep=False)
            return None
        raise ValueError(f"unknown GGUF value type {vtype}")


def is_gguf(path):
    try:
        with open(path, "rb") as f:
            return f.read(4) == b"GGUF"
    except OSError:
        return False


def read_metadata(path):
    """Return a dict of the few metadata fields the app needs. Raises ValueError on a non-GGUF file."""
    p = Path(path)
    with open(p, "rb") as f:
        if f.read(4) != b"GGUF":
            raise ValueError("not a GGUF file")
        r = _Reader(f)
        version = r.unpack("<I")
        if version < 2:
            raise ValueError("GGUF version 1 is not supported")
        r.unpack("<Q")  # tensor count
        n_kv = r.unpack("<Q")
        meta = {}
        for _ in range(n_kv):
            key = r.string()
            vtype = r.unpack("<I")
            val = r.value(vtype)
            if key.startswith("general.") or key.endswith(WANTED_SUFFIXES):
                meta[key] = val
    arch = meta.get("general.architecture", "unknown")
    size = p.stat().st_size
    ftype = meta.get("general.file_type")
    quant, bpw = FILE_TYPES.get(ftype, (None, None))
    params_b = round(size * 8 / bpw / 1e9, 2) if bpw else None
    n_layers = meta.get(f"{arch}.block_count")
    n_embd = meta.get(f"{arch}.embedding_length")
    n_head = meta.get(f"{arch}.attention.head_count")
    n_kv_head = meta.get(f"{arch}.attention.head_count_kv") or n_head
    kv_mb_4k = None
    if n_layers and n_embd and n_head:
        # KV cache at 4096 tokens, f16: 2 (K and V) x layers x tokens x kv_heads x head_dim x 2 bytes
        kv_mb_4k = round(2 * n_layers * 4096 * n_kv_head * (n_embd // n_head) * 2 / 2**20)
    return {"architecture": arch, "name": meta.get("general.name"), "size_label": meta.get("general.size_label"),
            "quant": quant, "params_b": params_b, "context_length": meta.get(f"{arch}.context_length"),
            "layers": n_layers, "kv_cache_mb_4k": kv_mb_4k, "file_bytes": size}
