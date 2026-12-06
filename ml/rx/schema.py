"""The parser's contract: prompt format and output schema.

The backend (backend/src/services/rxParser.ts) builds the same prompt, so a change here must be
made there too. GUIDE.md explains every labelling rule with examples.

Output, one object per medicine on the line:
  brand     the drug-list brand name if a candidate matches, else the name as written
  generic   generic name from the matching candidate, or null when no candidate matches
  strength  as written, with its unit ("500 mg"); null when not written
  form      Tablet | Capsule | Syrup | Suspension | Injection | Drops | Cream | Ointment |
            Gel | Inhaler | Spray | Sachet | Suppository | null (only when written)
  schedule  doses per time of day: [morning, noon, night] or [m, n, evening, night] for 4x;
            null when no frequency is given
  timing    before_food | after_food | null
  days      course length in days; null when not given or ongoing
  ongoing   true for "চলবে" / continue
  prn       true for "as needed": প্রয়োজনে, জ্বর হলে, SOS, if pain ...
  note      short leftover instruction (route, condition), else null
"""

from __future__ import annotations

import json
from typing import Any

FORMS = [
    "Tablet", "Capsule", "Syrup", "Suspension", "Injection", "Drops", "Cream", "Ointment",
    "Gel", "Inhaler", "Spray", "Sachet", "Suppository",
]
TIMINGS = ["before_food", "after_food"]

SYSTEM_SHORT = (
    "You read one line of a Bangladeshi prescription and return JSON only: "
    '{"meds":[{"brand","generic","strength","form","schedule","timing","days","ongoing","prn","note"}]}. '
    "Take brand and generic only from the candidates; if none matches, keep the brand as written and set generic to null."
)

SYSTEM_FULL = SYSTEM_SHORT + (
    "\nFields: strength as written with unit (\"500 mg\") or null. form one of "
    + ", ".join(FORMS)
    + " or null (only when written). schedule = doses per time of day, e.g. \"1+0+1\" -> [1,0,1], "
    "BD -> [1,0,1], TDS -> [1,1,1], QID -> [1,1,1,1], OD -> [1,0,0], HS / রাতে -> [0,0,1], ½ -> 0.5, "
    "\"২ চামচ দিনে ৩ বার\" -> [2,2,2]; null if no frequency. timing: before_food (খাবার আগে, খালি পেটে, ac) "
    "or after_food (খাবার পরে, ভরা পেটে, pc) or null. days: integer (১ সপ্তাহ = 7, ১ মাস = 30) or null. "
    "ongoing: true for চলবে / continue. prn: true for প্রয়োজনে, জ্বর হলে, ব্যথা হলে, SOS, if needed. "
    "note: short leftover instruction or null. Numbers may be written in Bangla digits.\n"
    "Example line: Tab. Napa 500 1+1+1 খাবার পরে ৫ দিন\n"
    'Example output: {"meds":[{"brand":"Napa","generic":"Paracetamol","strength":"500 mg","form":"Tablet",'
    '"schedule":[1,1,1],"timing":"after_food","days":5,"ongoing":false,"prn":false,"note":null}]}'
)


def user_message(line: str, candidates: list[str]) -> str:
    listed = "\n".join(f"- {c}" for c in candidates) if candidates else "- (none)"
    return f"Candidates:\n{listed}\n\nLine: {line}"


def med(
    brand: str,
    generic: str | None,
    strength: str | None = None,
    form: str | None = None,
    schedule: list[float] | None = None,
    timing: str | None = None,
    days: int | None = None,
    ongoing: bool = False,
    prn: bool = False,
    note: str | None = None,
) -> dict[str, Any]:
    if form is not None and form not in FORMS:
        raise ValueError(f"unknown form {form}")
    if timing is not None and timing not in TIMINGS:
        raise ValueError(f"unknown timing {timing}")
    clean_schedule = None if schedule is None else [int(x) if float(x).is_integer() else float(x) for x in schedule]
    return {
        "brand": brand,
        "generic": generic,
        "strength": strength,
        "form": form,
        "schedule": clean_schedule,
        "timing": timing,
        "days": days,
        "ongoing": ongoing,
        "prn": prn,
        "note": note,
    }


def answer(meds: list[dict[str, Any]]) -> str:
    return json.dumps({"meds": meds}, ensure_ascii=False, separators=(",", ":"))


def example(line: str, candidates: list[str], meds: list[dict[str, Any]], system: str = SYSTEM_SHORT) -> dict[str, Any]:
    return {
        "messages": [
            {"role": "system", "content": system},
            {"role": "user", "content": user_message(line, candidates)},
            {"role": "assistant", "content": answer(meds)},
        ]
    }
