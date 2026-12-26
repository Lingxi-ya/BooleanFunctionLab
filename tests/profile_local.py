"""Measure end-to-end runtime on synthetic inputs using the unmodified metric cores."""
from pathlib import Path
import json
import random
import statistics
import subprocess
import tempfile
import time

ROOT = Path(__file__).resolve().parents[1]


def bench(work, label, n, ids, m=0, second=False):
    core = ROOT / ("multi-output" if m else "") / "cpp/build" / ("vbf-core.exe" if m else "bf-core.exe")
    source = work / "table.txt"
    rng = random.Random(20261225 + n)
    if m:
        source.write_text(rng.randbytes(1 << n).hex(), encoding="ascii")
        assert m == 8
    else:
        source.write_text("0x" + rng.randbytes(1 << (n-3)).hex(), encoding="ascii")
    cmd = [str(core), "--input", str(source), "--out", str(work / "out"),
           "--n", str(n), "--metrics", ids]
    if m:
        cmd += ["--m", str(m)]
    if second:
        other = work / "second.txt"
        other.write_text("0x" + rng.randbytes(1 << (n-3)).hex(), encoding="ascii")
        cmd += ["--input2", str(other)]
    times = []
    for _ in range(3):
        start = time.perf_counter()
        result = subprocess.run(cmd, timeout=300, capture_output=True, check=True)
        times.append(time.perf_counter() - start)
        data = json.loads(result.stdout)
        assert data["ok"] and all(x["value"] != "超出范围" for x in data["results"])
    print(label, n, m, round(statistics.median(times), 4), flush=True)


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as tmp:
        work = Path(tmp)
        for n in (18, 20):
            bench(work, "export", n, "")
            bench(work, "spectrum", n, "nonlinearity,walsh_dist,correlation_immunity,resiliency,bent,plateaued")
            bench(work, "autocorrelation", n, "autocorr_dist,gac")
            bench(work, "cross", n, "crosscorr_dist", second=True)
            bench(work, "ea", n, "ea,degree")
        bench(work, "basic", 24, "degree,anf_terms,symmetric,self_dual,essential,balance")
        bench(work, "ai", 12, "ai")
        bench(work, "fai", 6, "fai")
        for n in (10, 12):
            bench(work, "vector-export", n, "", 8)
            bench(work, "vector-degree", n, "min_degree", 8)
            bench(work, "vector-spectrum", n, "nonlinearity,resiliency,linearity", 8)
            bench(work, "vector-distribution", n, "diff_uniformity,diff_stddev", 8)
