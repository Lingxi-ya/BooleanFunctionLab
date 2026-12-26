"""Exact closed-form reference cases for the vector engine. No external data."""
import argparse
import json
from pathlib import Path
import subprocess
import tempfile
import time

ROOT = Path(__file__).resolve().parents[1]
CORE = ROOT / "cpp/build/vbf-core.exe"
BASIC = "balance,image_size,fibers,fixed_points,coordinate_weights,coordinate_degrees,max_degree,min_degree,ai"
SPECTRUM = "nonlinearity,resiliency,bent,almost_optimal"


def run(core, root, label, n, m, body, spectral=True, extra=()):
    source = root / (label + ".txt")
    source.write_text(f"n={n}; m={m}\n" + "\n".join(
        f"f{i+1} = {term}" for i, term in enumerate(body)), encoding="utf8")
    selected = BASIC + ("," + SPECTRUM if spectral else "")
    before = time.perf_counter()
    p = subprocess.run([str(core), "--input", str(source), "--metrics", selected,
                        "--out", str(root / label), *extra], capture_output=True, timeout=300)
    data = json.loads(p.stdout)
    assert p.returncode == 0 and data["ok"], data
    assert data["input"]["n"] == n and data["input"]["m"] == m
    r = {x["id"]: x["value"] for x in data["results"]}
    assert set(r) == set(selected.split(","))
    print(label, n, m, round(time.perf_counter()-before, 3), r["min_degree"],
          r.get("nonlinearity", "-"), flush=True)
    return r, data


def identity(core, root, n, spectral):
    r, data = run(core, root, "identity", n, n, [f"x{i+1}" for i in range(n)], spectral)
    assert data["input"]["permutation"]
    assert r["image_size"] == r["fixed_points"] == str(1 << n)
    assert r["balance"] == "满足" and r["coordinate_weights"] == f"{n}/{n} 平衡"
    assert r["max_degree"] == r["min_degree"] == r["ai"] == "1"
    if spectral:
        assert r["nonlinearity"] == r["resiliency"] == "0"
        assert r["bent"] == r["almost_optimal"] == "不满足"
    return data


def indicators(core, root, n, m):
    # Each coordinate is a different point indicator on the first 6 bits.
    # The union of all 16 points is a subcube of codimension two. The
    # minimum nonzero degree is two, and a singleton attains distance one
    # to the zero function on the 6-bit domain.
    assert m in (4,12,16)
    body = []
    for i in range(m):
        terms = []
        for mask in range(64):
            if mask & i == i:
                terms.append("*".join(f"x{6-j}" for j in range(6) if mask & (1 << j)) or "1")
        body.append("+".join(terms))
    r, data = run(core, root, "indicators", n, m, body)
    assert r["balance"] == "不满足" and r["image_size"] == str(m+1)
    assert r["coordinate_weights"] == f"0/{m} 平衡"
    assert r["max_degree"] == "6" and r["min_degree"] == {4:"4", 12:"3", 16:"2"}[m]
    assert r["ai"] == "超出范围"
    assert r["nonlinearity"] == str(1 << (n-6))
    assert r["resiliency"] == "不具备0阶弹性"
    assert r["bent"] == r["almost_optimal"] == "不满足"
    assert not data["input"]["permutation"]


def quadratic(core, root, n):
    half = n//2
    term = "+".join(f"x{j+1}*x{half+j+1}" for j in range(half))
    r, _ = run(core, root, "quadratic", n, 1, [term])
    assert r["max_degree"] == r["min_degree"] == "2"
    assert r["nonlinearity"] == str((1 << (n-1)) - (1 << (half-1)))
    assert r["bent"] == r["almost_optimal"] == "满足"


def check_large_export(core, root, n, data):
    source = Path(data["files"][0])
    assert len(data["files"]) == 1 and source.name == "Truth_table_hex.txt"
    width = (n+3)//4
    assert source.stat().st_size == (1 << n)*(width+1)
    with source.open("rb") as stream:
        for i in [0, 1, (1 << (n-1))-1, 1 << (n-1), (1 << n)-1]:
            stream.seek(i*(width+1))
            assert stream.readline() == (f"{i:0{width}X}\n").encode()
    done = subprocess.run([str(core), "--n", str(n), "--m", str(n), "--input", str(source),
        "--radix", "hex", "--out", str(root / "reimport"), "--metrics", "fixed_points,min_degree,nonlinearity"],
        capture_output=True, check=True, timeout=300)
    reread = json.loads(done.stdout)
    values = {x["id"]: x["value"] for x in reread["results"]}
    assert values["fixed_points"] == str(1<<n) and values["min_degree"] == "1"
    assert values["nonlinearity"] == "超出范围"
    print("round-trip", n, "PASS", flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--core", type=Path, default=CORE)
    parser.add_argument("--stage", choices=["16", "17", "18", "22", "26", "all"], default="16")
    opt = parser.parse_args()
    for stage in (["16","17","18","22","26"] if opt.stage == "all" else [opt.stage]):
        with tempfile.TemporaryDirectory() as temp:
            folder = Path(temp)
            if stage == "16":
                identity(opt.core, folder, 16, True)
                indicators(opt.core, folder, 16, 16)
                quadratic(opt.core, folder, 16)
            if stage == "17":
                identity(opt.core, folder, 17, True)
            if stage == "18":
                indicators(opt.core, folder, 18, 16)
            if stage == "22":
                indicators(opt.core, folder, 22, 12)
            if stage == "26":
                data = identity(opt.core, folder, 26, False)
                check_large_export(opt.core, folder, 26, data)
                indicators(opt.core, folder, 26, 4)
            print(stage, "PASS", flush=True)
