"""Score parser answers against the hand-written test set.

Per expected medicine, each field counts as right or wrong. A medicine the answer leaves out
gets every field wrong; a medicine the answer invents counts as an "extra". `note` is free
text and not scored.

The generic is split three ways, because a wrong medicine is worse than an honest "unknown":
  right    same medicine (salt and word order ignored)
  unknown  the answer said null
  wrong    the answer named a different medicine  <- the dangerous case
"""

from __future__ import annotations

import json
import re
from dataclasses import dataclass, field
from typing import Any

from rx.retrieval import brand_key as _brand_key
from rx.retrieval import generic_key, word_similarity, words

FIELDS = ["brand", "generic", "strength", "form", "schedule", "timing", "days", "ongoing", "prn"]


def parse_answer(text: str) -> list[dict[str, Any]] | None:
    """The meds list from a model answer, or None if it is not valid JSON of the right shape."""
    text = text.strip()
    if text.startswith("```"):
        text = re.sub(r"^```[a-zA-Z]*\s*|\s*```$", "", text)
    try:
        data = json.loads(text)
    except json.JSONDecodeError:
        match = re.search(r"\{.*\}", text, re.DOTALL)
        if not match:
            return None
        try:
            data = json.loads(match.group(0))
        except json.JSONDecodeError:
            return None
    meds = data.get("meds") if isinstance(data, dict) else None
    if not isinstance(meds, list) or not all(isinstance(m, dict) for m in meds):
        return None
    return meds


def brand_key(brand: Any) -> str:
    """Same identity rule as retrieval: 'Seclo-20', 'Seclo' and 'SECLO capsule' are one brand."""
    return _brand_key(brand) if isinstance(brand, str) else ""


def strength_key(value: Any) -> str:
    if not isinstance(value, str):
        return ""
    s = value.lower().replace(" ", "")
    s = re.sub(r"(?<=\d)gm\b", "g", s)
    return s.replace("/", "+")


def schedule_key(value: Any) -> tuple[float, ...] | None:
    if not isinstance(value, list):
        return None
    try:
        return tuple(float(x) for x in value)
    except (TypeError, ValueError):
        return None


def field_right(name: str, expected: Any, got: Any) -> bool:
    if name == "brand":
        return brand_key(expected) == brand_key(got)
    if name == "generic":
        if expected is None:
            return got is None
        return isinstance(got, str) and generic_key(expected) == generic_key(got)
    if name == "strength":
        return strength_key(expected) == strength_key(got)
    if name == "schedule":
        return schedule_key(expected) == schedule_key(got)
    if name in ("ongoing", "prn"):
        return bool(expected) == bool(got)
    if name == "days":
        try:
            return (expected is None and got is None) or (got is not None and int(got) == int(expected))
        except (TypeError, ValueError):
            return False
    return expected == got


def align(expected: list[dict], got: list[dict]) -> list[tuple[dict, dict | None]]:
    """Pair each expected medicine with the answer's medicine for the same brand."""
    remaining = list(range(len(got)))
    pairs: list[tuple[dict, dict | None]] = []
    for exp in expected:
        best, best_score = None, 0.0
        for i in remaining:
            gb = got[i].get("brand")
            score = 1.0 if brand_key(gb) == brand_key(exp["brand"]) else word_similarity(brand_key(exp["brand"]), words(gb if isinstance(gb, str) else ""))
            if score > best_score:
                best, best_score = i, score
        if best is None or best_score < 0.3:
            # Fall back to position, so a wrong brand still gets its other fields scored.
            pos = len(pairs)
            best = pos if pos in remaining else None
        if best is not None:
            remaining.remove(best)
            pairs.append((exp, got[best]))
        else:
            pairs.append((exp, None))
    return pairs


@dataclass
class Score:
    lines: int = 0
    valid_json: int = 0
    lines_exact: int = 0
    meds: int = 0
    meds_exact: int = 0
    extra_meds: int = 0
    right: dict[str, int] = field(default_factory=lambda: {f: 0 for f in FIELDS})
    generic_unknown: int = 0
    generic_wrong: int = 0

    def add(self, expected: list[dict], answer_text: str) -> dict[str, Any]:
        self.lines += 1
        got = parse_answer(answer_text)
        detail: dict[str, Any] = {"valid": got is not None, "fields": []}
        if got is None:
            self.meds += len(expected)
            for exp in expected:
                if exp.get("generic") is not None:
                    self.generic_unknown += 1
            return detail
        self.valid_json += 1
        self.extra_meds += max(0, len(got) - len(expected))
        all_right = len(got) == len(expected)
        for exp, ans in align(expected, got):
            self.meds += 1
            ans = ans or {}
            ok = {f: field_right(f, exp.get(f), ans.get(f)) for f in FIELDS}
            for f, good in ok.items():
                self.right[f] += good
            if exp.get("generic") is not None and not ok["generic"]:
                if ans.get("generic") is None:
                    self.generic_unknown += 1
                else:
                    self.generic_wrong += 1
            med_ok = all(ok.values())
            self.meds_exact += med_ok
            all_right = all_right and med_ok
            detail["fields"].append({f: v for f, v in ok.items() if not v})
        self.lines_exact += all_right
        return detail

    def summary(self) -> dict[str, float]:
        pct = lambda a, b: round(100 * a / b, 1) if b else 0.0  # noqa: E731
        out = {
            "lines": self.lines,
            "valid_json_%": pct(self.valid_json, self.lines),
            "line_exact_%": pct(self.lines_exact, self.lines),
            "med_exact_%": pct(self.meds_exact, self.meds),
            "extra_meds": self.extra_meds,
            "generic_wrong_%": pct(self.generic_wrong, self.meds),
            "generic_unknown_%": pct(self.generic_unknown, self.meds),
        }
        for f in FIELDS:
            out[f"{f}_%"] = pct(self.right[f], self.meds)
        field_avg = sum(self.right.values()) / (len(FIELDS) * self.meds) if self.meds else 0
        out["field_avg_%"] = round(100 * field_avg, 1)
        return out
