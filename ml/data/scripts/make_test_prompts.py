"""Attach the retrieval candidates to every test line (data/test_prompts.jsonl).

Every system under test (rules, base models, fine-tuned models, Gemini) reads the same
candidates, so differences in the scores come from the parser, not from retrieval.

Usage:  python ml/data/scripts/make_test_prompts.py
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

ML = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ML))

from rx.retrieval import DrugIndex  # noqa: E402

SRC = ML / "data" / "test.jsonl"
OUT = ML / "data" / "test_prompts.jsonl"


def main() -> int:
    index = DrugIndex.load()
    n = 0
    with SRC.open(encoding="utf-8") as src, OUT.open("w", encoding="utf-8") as out:
        for row in src:
            case = json.loads(row)
            case["candidates"] = [b.describe() for b, _ in index.search(case["line"])]
            out.write(json.dumps(case, ensure_ascii=False) + "\n")
            n += 1
    print(f"{n} test lines with candidates -> {OUT}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
