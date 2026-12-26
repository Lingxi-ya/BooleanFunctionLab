"""End-to-end checks using closed-form Boolean functions. Run separately from small tests."""
import argparse
import json
import random
from pathlib import Path
import subprocess
import tempfile
import time

ROOT = Path(__file__).resolve().parents[1]
CORE = ROOT / "cpp/build/bf-core.exe"
IDS = ("balance,degree,anf_terms,essential,symmetric,self_dual,nonlinearity,bent,plateaued,"
       "walsh_dist,correlation_immunity,resiliency,sac,pc,gac,autocorr_dist,ai,fai")


def items(data, key="results"):
    return {item["id"]: item for item in data[key]}


def check_hist(item, expected):
    assert item["counts"] == [{"value": value, "count": expected[value]} for value in sorted(expected)], item
    assert item["countTotal"] == len(expected)


def verify(n, core, folder):
    size = 1 << n
    source = folder / "函数.txt"
    def check(label, path, ids, *args):
        start = time.perf_counter()
        cmd = [str(core), "--input", str(path), "--metrics", ids, "--out", str(folder / label), *args]
        p = subprocess.run(cmd, capture_output=True, timeout=300)
        data = json.loads(p.stdout)
        assert p.returncode == 0 and data["ok"], data
        assert data["inputs"][0]["n"] == n
        assert [item["id"] for item in data["results"]] == ids.split(",")
        assert len(data["files"]) == 1 and Path(data["files"][0]).stat().st_size == size+1
        print(n, label, round(time.perf_counter() - start, 3), flush=True)
        return data

    source.write_text(f"n={n};" + "+".join(f"x{i}" for i in range(1, n+1)), encoding="utf-8")
    affine = check("parity", source, IDS + ",ea", "--pc-k", str(n),
                   "--ea-beta", "1"*n, "--ea-epsilon", "1")
    r = items(affine)
    expected = dict(balance="满足", degree="1", anf_terms=str(n), essential=str(n), symmetric="满足",
                    self_dual="满足" if n % 2 else "不满足", nonlinearity="0", bent="不满足",
                    plateaued="满足", correlation_immunity=str(n-1), resiliency=str(n-1),
                    sac="不满足", pc="不满足", gac=f"Δ={size}", ai="1", fai="1", ea="已计算")
    for key, value in expected.items():
        assert r[key]["value"] == value, (key, r[key])
    assert r["gac"]["detail"].startswith(f"σ={size**3}；")
    check_hist(r["walsh_dist"], {0: size-1, size: 1})
    check_hist(r["autocorr_dist"], {-size: size//2, size: size//2})
    image = items(affine, "transformedResults")
    assert image["degree"]["value"] == "0" and image["essential"]["value"] == "0"
    check_hist(image["walsh_dist"], {-size: 1, 0: size-1})
    check_hist(image["autocorr_dist"], {size: size})
    assert image["gac"]["detail"].startswith(f"σ={size**3}；")
    assert image["ai"]["value"] == image["fai"]["value"] == "0"

    # Cross-correlation of parity with its complement.
    binary = Path(affine["files"][0])
    other = folder / "补函数.txt"
    table = bytes.maketrans(b"01", b"10")
    with binary.open("rb") as a, other.open("wb") as b:
        while chunk := a.read(1 << 20):
            b.write(chunk.translate(table))
    cross = check("cross", binary, "crosscorr_dist", "--input2", str(other))
    c = items(cross)["crosscorr_dist"]
    check_hist(c, {-size: size//2, size: size//2})
    assert c["stats"]["minAbs"] == c["stats"]["maxAbs"] == size

    # Independent sum of disjoint quadratic pairs, with one free variable for odd n.
    half = n // 2
    source.write_text(f"n={n};" + "+".join(f"x{i}*x{i+half}" for i in range(1, half+1)), encoding="utf-8")
    pair = check("quadratic", source, IDS, "--pc-k", str(n))
    r = items(pair)
    amp = 1 << (n-half)
    active = 1 << (2*half)
    expected = {-amp: (active-(1 << half))//2, amp: (active+(1 << half))//2}
    if n % 2:
        expected[0] = size-active
    check_hist(r["walsh_dist"], expected)
    shifts = 1 << (n % 2)
    check_hist(r["autocorr_dist"], {0: size-shifts, size: shifts})
    assert r["gac"]["value"] == f"Δ={size if n % 2 else 0}"
    assert r["gac"]["detail"].startswith(f"σ={shifts*size**2}；")
    assert r["autocorr_dist"]["stats"]["nonzeroMaxAbs"] == (size if n % 2 else 0)
    assert r["nonlinearity"]["value"] == str((size-amp)//2)
    assert r["plateaued"]["value"] == "满足"
    for key in ("bent", "sac", "pc"):
        assert r[key]["value"] == ("不满足" if n % 2 else "满足")
    assert r["degree"]["value"] == "2" and r["essential"]["value"] == str(2*half)
    assert r["ai"]["value"] == r["fai"]["value"] == "超出范围"

    # Dense binary input, encoded as hexadecimal. Check global identities
    # without relying on the core's own ANF or spectrum implementation.
    rng = random.Random(n)
    ones = 0
    with source.open("wb") as f:
        f.write(b"0x")
        for _ in range(size >> 20):
            block = rng.randbytes(1 << 17)
            ones += int.from_bytes(block, "little").bit_count()
            f.write(block.hex().encode("ascii"))
    dense = check("dense", source, "balance,degree,nonlinearity,walsh_dist,gac,autocorr_dist")
    r = items(dense)
    def moment(key, power):
        return sum(row["count"] * row["value"]**power for row in r[key]["counts"])
    assert r["balance"]["detail"] == f"汉明重量 {ones} / {size}"
    assert (r["degree"]["value"] == str(n)) == bool(ones & 1)
    assert moment("walsh_dist", 0) == moment("autocorr_dist", 0) == size
    assert moment("walsh_dist", 2) == size**2
    assert moment("autocorr_dist", 1) == (size - 2*ones)**2
    assert moment("walsh_dist", 4) == size * moment("autocorr_dist", 2)
    assert r["gac"]["detail"].startswith(f"σ={moment('autocorr_dist', 2)}；")
    peak = max(abs(x["value"]) for x in r["walsh_dist"]["counts"])
    assert r["nonlinearity"]["value"] == str((size - peak)//2)
    print(n, "PASS", flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("n", type=int, choices=[24, 25, 26])
    parser.add_argument("--core", type=Path, default=CORE)
    options = parser.parse_args()
    with tempfile.TemporaryDirectory() as tmp:
        verify(options.n, options.core, Path(tmp))
