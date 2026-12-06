"""Merge the DGDA registry and the Mendeley dataset into one clean drug list.

Inputs (downloaded by fetch_dgda.py and by hand, see ../SOURCES.md):
  raw/dgda_drugs.jsonl                    DGDA registered products (primary, official)
  raw/mendeley/bd_medicinal_products.csv  Mendeley "Medicinal Products in Bangladesh" (CC BY 4.0)

Output:
  drugs.csv  brand, generic, strength, form, company, source, dar_number

Rules:
  - Human medicines only: veterinary products and raw materials are dropped.
  - DGDA wins. A Mendeley row is added only when DGDA has no product with the same
    brand + strength + form (case and spacing ignored).
  - Rows without a brand or a generic are dropped.
"""

from __future__ import annotations

import csv
import json
import re
import sys
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DGDA = ROOT / "raw" / "dgda_drugs.jsonl"
MENDELEY = ROOT / "raw" / "mendeley" / "bd_medicinal_products.csv"
OUT = ROOT / "drugs.csv"

FIELDS = ["brand", "generic", "strength", "form", "company", "source", "dar_number"]

VET_NAME = re.compile(r"\bvet\b", re.IGNORECASE)
NON_HUMAN_FORMS = {"bolus", "raw materials", "premix", "water soluble powder", "feed additive"}


def clean(text: str | None) -> str:
    return re.sub(r"\s+", " ", (text or "").strip())


def key(brand: str, strength: str, form: str) -> tuple[str, str, str]:
    def norm(s: str) -> str:
        return re.sub(r"[\s.]+", "", s.lower())

    return norm(brand), norm(strength), norm(form)


def is_human(brand: str, form: str, company: str) -> bool:
    if VET_NAME.search(brand) or "vet" in form.lower().split():
        return False
    if form.lower() in NON_HUMAN_FORMS:
        return False
    return "animal" not in company.lower() and "veterinary" not in company.lower()


def split_generic(raw: str) -> tuple[str, str]:
    """'Paracetamol + Caffeine  500 mg + 65 mg' -> ('Paracetamol + Caffeine', '500 mg + 65 mg').

    DGDA separates the generic and the strength with two spaces; fall back to the first digit.
    """
    raw = (raw or "").strip()
    if "  " in raw:
        generic, _, strength = raw.partition("  ")
        return clean(generic), clean(strength)
    match = re.search(r"\s(\d[\d.,]*\s*(mg|mcg|gm|g|ml|iu|%|unit|units)\b.*)$", raw, re.IGNORECASE)
    if match:
        return clean(raw[: match.start()]), clean(match.group(1))
    return clean(raw), ""


def dgda_rows() -> list[dict[str, str]]:
    rows = []
    with DGDA.open(encoding="utf-8") as f:
        for line in f:
            item = json.loads(line)
            brand = clean(item.get("trade_name"))
            form = clean(item.get("dosage_form"))
            company = clean(item.get("company"))
            generic, strength = split_generic(item.get("generic_content_raw") or "")
            if not brand or not generic or not is_human(brand, form, company):
                continue
            rows.append(
                {
                    "brand": brand,
                    "generic": generic,
                    "strength": strength,
                    "form": form,
                    "company": company,
                    "source": "dgda",
                    "dar_number": clean(item.get("dar_number")),
                }
            )
    return rows


def mendeley_rows() -> list[dict[str, str]]:
    rows = []
    with MENDELEY.open(encoding="utf-8-sig", newline="") as f:
        for item in csv.DictReader(f):
            brand = clean(item.get("brandName"))
            generic = clean(item.get("genericName"))
            form = clean(item.get("dosageType"))
            company = clean(item.get("manufacturer"))
            if not brand or not generic or not is_human(brand, form, company):
                continue
            rows.append(
                {
                    "brand": brand,
                    "generic": generic,
                    "strength": clean(item.get("strength")),
                    "form": form,
                    "company": company,
                    "source": "mendeley",
                    "dar_number": "",
                }
            )
    return rows


def main() -> int:
    merged: dict[tuple[str, str, str], dict[str, str]] = {}
    for row in dgda_rows():
        merged.setdefault(key(row["brand"], row["strength"], row["form"]), row)
    dgda_count = len(merged)
    for row in mendeley_rows():
        merged.setdefault(key(row["brand"], row["strength"], row["form"]), row)

    rows = sorted(merged.values(), key=lambda r: (r["brand"].lower(), r["strength"], r["form"]))
    with OUT.open("w", encoding="utf-8", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=FIELDS)
        writer.writeheader()
        writer.writerows(rows)

    sources = Counter(r["source"] for r in rows)
    brands = len({r["brand"].lower() for r in rows})
    generics = len({r["generic"].lower() for r in rows})
    print(f"DGDA products: {dgda_count}; added from Mendeley: {sources['mendeley']}")
    print(f"total rows: {len(rows)}; distinct brands: {brands}; distinct generics: {generics}")
    return 0 if rows else 1


if __name__ == "__main__":
    sys.exit(main())
