"""The audit trail: one JSON record per desk run, chained by hash.

A record holds everything needed to trace the brief back to its inputs: each input's last
date and source, the model version and weights, the code commit, the forecast, the cutoff,
the flag, and the brief with the result of its checks. Each record stores the hash of the
one before it, so editing or removing an old record breaks the chain and `verify_chain`
reports where.

Raw values of restricted sources (the MOVE index, VIX) are never written. The record keeps
only numbers derived from them.
"""
import hashlib
import json
import os

GENESIS = "0" * 64
INDEX = "index.json"


def _number(x):
    """Write a number exactly as JavaScript's JSON.stringify does, so the chain can be
    re-checked in a browser as well as here."""
    if isinstance(x, bool):
        return "true" if x else "false"
    if isinstance(x, int):
        return str(x)
    if x != x or x in (float("inf"), float("-inf")):
        raise ValueError("a record cannot hold NaN or infinity")
    if x == int(x) and abs(x) < 1e21:
        return str(int(x))
    text = repr(float(x))
    if 1e-6 <= abs(x) < 1e21:
        if "e" in text or "E" in text:
            from decimal import Decimal
            text = format(Decimal(text), "f")
        return text
    mantissa, _, exponent = text.partition("e")
    e = int(exponent)
    return f"{mantissa}e{'+' if e > 0 else '-'}{abs(e)}"


def canonical(obj):
    """One fixed text form of a record body: keys sorted, no spaces, numbers as JavaScript
    writes them. The hash is taken over this text."""
    if obj is None:
        return "null"
    if isinstance(obj, (bool, int, float)):
        return _number(obj)
    if isinstance(obj, str):
        return json.dumps(obj, ensure_ascii=False)
    if isinstance(obj, (list, tuple)):
        return "[" + ",".join(canonical(v) for v in obj) + "]"
    if isinstance(obj, dict):
        return "{" + ",".join(json.dumps(str(k), ensure_ascii=False) + ":" + canonical(obj[k])
                              for k in sorted(obj, key=str)) + "}"
    raise TypeError(f"cannot put a {type(obj).__name__} in a record")


def hash_of(body, previous_hash):
    """sha256 over the previous hash and the record body (everything except the `chain` block)."""
    return hashlib.sha256((previous_hash + canonical(body)).encode("utf-8")).hexdigest()


def read_index(records_dir):
    path = os.path.join(records_dir, INDEX)
    try:
        with open(path, encoding="utf-8") as fh:
            return json.load(fh)
    except (OSError, ValueError):
        return []


def seal(body, records_dir):
    """Attach the chain block to a record body. Does not write anything."""
    index = read_index(records_dir)
    previous = index[-1]["hash"] if index else GENESIS
    return {**body, "chain": {"sequence": len(index) + 1, "previous_hash": previous,
                              "hash": hash_of(body, previous)}}


def write(record, records_dir):
    """Write a sealed record and add it to the index. Returns the file name."""
    os.makedirs(records_dir, exist_ok=True)
    name = f"{record['id']}.json"
    path = os.path.join(records_dir, name)
    if os.path.exists(path):
        raise FileExistsError(f"record {name} already exists: records are never overwritten")
    with open(path, "w", encoding="utf-8") as fh:
        json.dump(record, fh, indent=1, ensure_ascii=False)
    index = read_index(records_dir)
    primary = record.get("forecasts", {}).get(record.get("primary_horizon"), {})
    index.append({
        "id": record["id"], "file": name, "as_of": record["as_of"],
        "generated_at": record["generated_at"], "flag": primary.get("flag"),
        "forecast_bp": primary.get("forecast_bp"), "baseline_bp": primary.get("baseline_bp"),
        "horizon": record.get("primary_horizon"), "degraded": primary.get("degraded"),
        "sequence": record["chain"]["sequence"], "hash": record["chain"]["hash"],
    })
    with open(os.path.join(records_dir, INDEX), "w", encoding="utf-8") as fh:
        json.dump(index, fh, indent=1)
    return name


def verify_chain(records_dir):
    """Recompute every hash. Returns (ok, problems)."""
    problems = []
    previous = GENESIS
    for n, row in enumerate(read_index(records_dir), start=1):
        path = os.path.join(records_dir, row["file"])
        try:
            with open(path, encoding="utf-8") as fh:
                rec = json.load(fh)
        except (OSError, ValueError) as exc:
            problems.append(f"record {row['id']}: cannot be read ({type(exc).__name__})")
            previous = row.get("hash", previous)
            continue
        chain = rec.get("chain", {})
        body = {k: v for k, v in rec.items() if k != "chain"}
        if chain.get("sequence") != n:
            problems.append(f"record {row['id']}: sequence is {chain.get('sequence')}, expected {n}")
        if chain.get("previous_hash") != previous:
            problems.append(f"record {row['id']}: does not point at the record before it")
        expected = hash_of(body, chain.get("previous_hash", ""))
        if chain.get("hash") != expected:
            problems.append(f"record {row['id']}: contents do not match its hash (edited after sealing)")
        if row.get("hash") != chain.get("hash"):
            problems.append(f"record {row['id']}: index and record disagree on the hash")
        previous = chain.get("hash", previous)
    return (not problems), problems


def main(argv=None):
    import argparse
    import sys
    ap = argparse.ArgumentParser(description="Check the desk record chain.")
    ap.add_argument("records_dir", nargs="?", default=os.path.join(
        os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "site", "data", "desk", "records"))
    args = ap.parse_args(argv)
    ok, problems = verify_chain(args.records_dir)
    count = len(read_index(args.records_dir))
    if ok:
        print(f"chain ok: {count} record(s)")
        return 0
    for p in problems:
        print(p)
    return 1


if __name__ == "__main__":
    import sys
    sys.exit(main())
