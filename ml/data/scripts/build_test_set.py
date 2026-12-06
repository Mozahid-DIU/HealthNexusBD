"""Turn test_cases.py into data/test.jsonl, checking every case against the drug list.

Fails if a brand is not in the list, a field has the wrong type, or a case repeats a training
line. Prints every case with its filled-in generic for a manual read-through.

Usage:  python ml/data/scripts/build_test_set.py
"""

from __future__ import annotations

import json
import sys
from collections import Counter
from pathlib import Path

ML = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ML))
sys.path.insert(0, str(ML / "data"))

from rx.retrieval import DrugIndex  # noqa: E402
from rx.schema import FORMS, TIMINGS  # noqa: E402
from test_cases import CASES  # noqa: E402

OUT = ML / "data" / "test.jsonl"


def check(med: dict, where: str) -> None:
    if med["form"] is not None and med["form"] not in FORMS:
        raise SystemExit(f"{where}: bad form {med['form']}")
    if med["timing"] is not None and med["timing"] not in TIMINGS:
        raise SystemExit(f"{where}: bad timing {med['timing']}")
    if med["schedule"] is not None and not all(isinstance(x, (int, float)) for x in med["schedule"]):
        raise SystemExit(f"{where}: bad schedule {med['schedule']}")
    if med["days"] is not None and not isinstance(med["days"], int):
        raise SystemExit(f"{where}: bad days {med['days']}")


def main() -> int:
    index = DrugIndex.load()
    train_lines = set()
    for name in ("train.jsonl", "val.jsonl"):
        path = ML / "data" / name
        if path.exists():
            for row in path.open(encoding="utf-8"):
                train_lines.add(json.loads(row)["messages"][1]["content"].rsplit("Line: ", 1)[1].strip())

    rows = []
    for n, (tag, line, meds) in enumerate(CASES, 1):
        where = f"case {n} ({line[:40]})"
        if line.strip() in train_lines:
            raise SystemExit(f"{where}: also in the training data")
        filled = []
        for med in meds:
            brand = index.lookup(med["brand"])
            if brand is None:
                raise SystemExit(f"{where}: brand {med['brand']} not in the drug list")
            med = dict(med, brand=brand.name)
            if med["generic"] == "AUTO":
                med["generic"] = brand.primary_generic
            check(med, where)
            filled.append(med)
        rows.append({"id": n, "tag": tag, "line": line, "meds": filled})
        print(f"{n:3} [{tag}] {line}\n      " + " | ".join(f"{m['brand']} -> {m['generic']}" for m in filled))

    with OUT.open("w", encoding="utf-8") as f:
        for row in rows:
            f.write(json.dumps(row, ensure_ascii=False) + "\n")
    print(f"\n{len(rows)} cases, {sum(len(r['meds']) for r in rows)} medicines -> {OUT}")
    print(dict(Counter(r["tag"] for r in rows)))
    return 0


if __name__ == "__main__":
    sys.exit(main())
