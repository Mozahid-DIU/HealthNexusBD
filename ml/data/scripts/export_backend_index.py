"""Export the drug list for the backend: backend/data/drug-index.json.

One entry per brand (variants merged, as in rx/retrieval.py), with exactly the fields the
candidate line shows. The backend's retrieval (backend/src/services/rx/retrieval.ts) builds
its trigram index from this file, so production candidates match training candidates.

Also writes backend/data/retrieval-parity.json: lines and the candidates Python retrieves
for them, which the backend test suite checks its own retrieval against.

Usage:  python ml/data/scripts/export_backend_index.py
"""

from __future__ import annotations

import json
import random
import sys
from pathlib import Path

ML = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ML))

import csv  # noqa: E402

from rx.retrieval import MAX_CANDIDATES, MIN_SCORE, STOPWORDS, DrugIndex, brand_key, generic_key  # noqa: E402
from rx.schema import SYSTEM_FULL, SYSTEM_SHORT, user_message  # noqa: E402

OUT_DIR = ML.parent / "backend" / "data"


def main() -> int:
    index = DrugIndex.load()
    brands = []
    for key in sorted(index.brands):
        b = index.brands[key]
        line = b.describe()
        _, generics, strengths, forms = line.split(" | ")
        brands.append({"k": key, "n": b.name, "g": generics, "s": strengths, "f": forms})
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    payload = {
        "source": "DGDA registry (DGHS OCL, 2026-12-05) + Mendeley 10.17632/zhtvkny53n.1 (CC BY 4.0); see ml/data/SOURCES.md",
        "stopwords": sorted(STOPWORDS),
        "minScore": MIN_SCORE,
        "maxCandidates": MAX_CANDIDATES,
        "brands": brands,
    }
    (OUT_DIR / "drug-index.json").write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

    # Parity cases: every test line plus a random sample of training lines.
    lines = [json.loads(l)["line"] for l in (ML / "data" / "test.jsonl").open(encoding="utf-8")]
    train = [json.loads(l)["messages"][1]["content"].rsplit("Line: ", 1)[1] for l in (ML / "data" / "train.jsonl").open(encoding="utf-8")]
    lines += random.Random(1).sample(train, 150)
    parity = [{"line": line, "candidates": [b.describe() for b, _ in index.search(line)]} for line in lines]
    (OUT_DIR / "retrieval-parity.json").write_text(json.dumps(parity, ensure_ascii=False, indent=0), encoding="utf-8")

    # Key parity: raw registry brand names and generic spellings with their Python keys.
    with (ML / "data" / "drugs.csv").open(encoding="utf-8", newline="") as f:
        rows = list(csv.DictReader(f))
    sample = random.Random(2).sample(rows, 400)
    keys = {
        "brands": [[r["brand"], brand_key(r["brand"])] for r in sample]
        + [[n, brand_key(n)] for n in ("Seclo-20", "B-Cef", "Hepa-B", "Cresta 20 MUPS Tablet", "roxolyte f.c tablet", "D-Cap 40,000", "নাপা ৫০০")],
        "generics": [[r["generic"], generic_key(r["generic"])] for r in sample]
        + [[g, generic_key(g)] for g in ("Paracetamol (IV Infusion)", "Caffeine + Paracetamol", "Cetirizine Dihydrochloride")],
    }
    (OUT_DIR / "key-parity.json").write_text(json.dumps(keys, ensure_ascii=False, indent=0), encoding="utf-8")

    # The prompts, so the backend asks Gemini exactly as the evaluation did.
    prompts = {"systemShort": SYSTEM_SHORT, "systemFull": SYSTEM_FULL,
               "userExample": user_message("Tab. Napa 500 1+1+1", ["Napa | Paracetamol | 500 mg | Tablet"]),
               "userEmpty": user_message("x", [])}
    (OUT_DIR / "rx-prompts.json").write_text(json.dumps(prompts, ensure_ascii=False, indent=1), encoding="utf-8")

    size = (OUT_DIR / "drug-index.json").stat().st_size
    print(f"{len(brands)} brands -> drug-index.json ({size / 1e6:.1f} MB); {len(parity)} parity lines")
    return 0


if __name__ == "__main__":
    sys.exit(main())
