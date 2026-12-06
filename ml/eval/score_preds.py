"""Score a predictions file (one {"id", "answer"} per line) against the test set.

Usage:  python ml/eval/score_preds.py ml/results/preds_rules.jsonl [--name rules] [--show 10]
"""

from __future__ import annotations

import argparse
import json
import sys
from collections import defaultdict
from pathlib import Path

ML = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ML))

from rx.scoring import Score  # noqa: E402


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("preds", type=Path)
    parser.add_argument("--name", default=None)
    parser.add_argument("--show", type=int, default=0, help="print this many wrong lines")
    args = parser.parse_args()

    cases = {c["id"]: c for c in (json.loads(l) for l in (ML / "data" / "test.jsonl").open(encoding="utf-8"))}
    preds = [json.loads(l) for l in args.preds.open(encoding="utf-8") if l.strip()]
    if {p["id"] for p in preds} != set(cases):
        raise SystemExit("predictions do not cover the test set exactly")

    score, by_tag, wrong = Score(), defaultdict(Score), []
    for p in preds:
        case = cases[p["id"]]
        detail = score.add(case["meds"], p["answer"])
        by_tag[case["tag"]].add(case["meds"], p["answer"])
        if not detail["valid"] or any(detail["fields"]):
            wrong.append((case, p["answer"], detail))

    name = args.name or args.preds.stem.removeprefix("preds_")
    result = {"system": name, **score.summary(), "by_tag": {t: s.summary()["field_avg_%"] for t, s in sorted(by_tag.items())}}
    out = args.preds.with_name(f"score_{name}.json")
    out.write_text(json.dumps(result, indent=1, ensure_ascii=False), encoding="utf-8")
    print(json.dumps(result, indent=1, ensure_ascii=False))
    for case, answer, detail in wrong[: args.show]:
        print(f"\n#{case['id']} [{case['tag']}] {case['line']}\n  got: {answer}\n  wrong: {detail['fields'] if detail['valid'] else 'invalid JSON'}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
