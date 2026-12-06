"""Download the DGDA registered drug list from the DGHS terminology server (OCL).

Source: MoHFW / DGDA-Drugs on https://api.tr.ocl.dghs.gov.bd — the code system behind the
Bangladesh Core FHIR value set "DGDA Registered Drugs". Registration data is owned by DGDA,
curated by DGHS, and publicly viewable (public_access = View).

Writes one JSON object per finished drug product to ml/data/raw/dgda_drugs.jsonl.
Re-running resumes: pages already saved are skipped. Polite: one request at a time with a pause.

Usage:  python ml/data/scripts/fetch_dgda.py
"""

from __future__ import annotations

import json
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

BASE = "https://api.tr.ocl.dghs.gov.bd/orgs/MoHFW/sources/DGDA-Drugs/concepts/"
PAGE_SIZE = 500
PAUSE_SECONDS = 0.5
RETRIES = 4

ROOT = Path(__file__).resolve().parents[1]
PAGES_DIR = ROOT / "raw" / "dgda_pages"
OUT = ROOT / "raw" / "dgda_drugs.jsonl"


def get_json(url: str) -> tuple[list[dict], dict[str, str]]:
    last_error: Exception | None = None
    for attempt in range(RETRIES):
        try:
            req = urllib.request.Request(url, headers={"Accept": "application/json", "User-Agent": "healthnexus-research/1.0"})
            with urllib.request.urlopen(req, timeout=90) as resp:
                return json.load(resp), {k.lower(): v for k, v in resp.headers.items()}
        except (urllib.error.URLError, TimeoutError, json.JSONDecodeError) as err:
            last_error = err
            time.sleep(2 ** attempt)
    raise RuntimeError(f"Failed after {RETRIES} tries: {url}: {last_error}")


def fetch_pages() -> None:
    PAGES_DIR.mkdir(parents=True, exist_ok=True)
    page = 1
    total_pages: int | None = None
    while total_pages is None or page <= total_pages:
        target = PAGES_DIR / f"page_{page:04d}.json"
        if target.exists() and total_pages is not None:
            page += 1
            continue
        rows, headers = get_json(f"{BASE}?limit={PAGE_SIZE}&page={page}&verbose=true")
        found = int(headers.get("num_found", "0"))
        total_pages = max(1, -(-found // PAGE_SIZE))
        target.write_text(json.dumps(rows, ensure_ascii=False), encoding="utf-8")
        print(f"page {page}/{total_pages}: {len(rows)} rows", flush=True)
        page += 1
        time.sleep(PAUSE_SECONDS)


def flatten() -> int:
    count = 0
    seen: set[str] = set()
    with OUT.open("w", encoding="utf-8") as out:
        for path in sorted(PAGES_DIR.glob("page_*.json")):
            for concept in json.loads(path.read_text(encoding="utf-8")):
                if concept.get("concept_class") != "Drug" or concept.get("retired"):
                    continue
                if concept["id"] in seen:
                    continue
                seen.add(concept["id"])
                extras = concept.get("extras") or {}
                out.write(
                    json.dumps(
                        {
                            "id": concept["id"],
                            "trade_name": extras.get("trade_name") or concept.get("display_name"),
                            "company": extras.get("company"),
                            "dar_number": extras.get("dar_number"),
                            "dosage_form": extras.get("dosage_form"),
                            "generic_content_raw": extras.get("generic_content_raw"),
                            "quality_flag": extras.get("dar_quality_flag") or None,
                        },
                        ensure_ascii=False,
                    )
                    + "\n"
                )
                count += 1
    return count


if __name__ == "__main__":
    fetch_pages()
    n = flatten()
    print(f"wrote {n} drug products to {OUT}")
    sys.exit(0 if n > 0 else 1)
