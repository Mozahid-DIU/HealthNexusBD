"""Generate the synthetic training set for HealthNexus-Med.

Each example is one prescription line written the way Bangladeshi doctors write them
(abbreviations, "1+0+1", Bangla digits and words, typos, several medicines on a line), the
drug candidates that retrieval finds for it, and the correct JSON.

Retrieval here is the real one (rx/retrieval.py), so the model trains on the same kind of
candidate lists it gets in use, including lists that miss a misspelled brand (then the
correct answer keeps the brand as written and sets generic to null).

The hand-written test set (data/test.jsonl) is separate and never generated here.

Usage:  python ml/data/scripts/make_dataset.py [--train 1500] [--val 150] [--seed 7]
"""

from __future__ import annotations

import argparse
import json
import random
import re
import sys
from dataclasses import dataclass
from pathlib import Path

ML = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ML))

from rx.retrieval import DrugIndex, Product, brand_key, form_category, generic_key  # noqa: E402
from rx.schema import example, med  # noqa: E402

OUT_DIR = ML / "data"

BN = str.maketrans("0123456789", "০১২৩৪৫৬৭৮৯")


def bn(text: str) -> str:
    return text.translate(BN)


# --- Forms -------------------------------------------------------------------------------

CATEGORY_WEIGHTS = {
    "Tablet": 45, "Capsule": 20, "Syrup": 9, "Suspension": 5, "Injection": 4, "Drops": 5,
    "Cream": 2, "Ointment": 2, "Gel": 1, "Inhaler": 3, "Spray": 1, "Sachet": 2, "Suppository": 1,
}

# Prefix written on the line -> the form label it implies.
PREFIXES = {
    "Tablet": [("Tab.", "Tablet"), ("Tab", "Tablet"), ("T.", "Tablet"), ("tab.", "Tablet"), ("TAB.", "Tablet")],
    "Capsule": [("Cap.", "Capsule"), ("Cap", "Capsule"), ("C.", "Capsule"), ("cap.", "Capsule")],
    "Syrup": [("Syp.", "Syrup"), ("Syr.", "Syrup"), ("Syp", "Syrup"), ("syrup", "Syrup")],
    "Suspension": [("Susp.", "Suspension"), ("Syp.", "Syrup"), ("Susp", "Suspension")],
    "Injection": [("Inj.", "Injection"), ("Inj", "Injection")],
    "Drops": [("Drop", "Drops"), ("E/D", "Drops"), ("Eye drop", "Drops"), ("Ped. drop", "Drops")],
    "Cream": [("Cream", "Cream"), ("Crm.", "Cream")],
    "Ointment": [("Oint.", "Ointment"), ("Ointment", "Ointment")],
    "Gel": [("Gel", "Gel")],
    "Inhaler": [("Inh.", "Inhaler"), ("Inhaler", "Inhaler")],
    "Spray": [("Nasal spray", "Spray"), ("Spray", "Spray")],
    "Sachet": [("Sachet", "Sachet"), ("Sach.", "Sachet")],
    "Suppository": [("Supp.", "Suppository"), ("Suppo.", "Suppository")],
}

UNIT_WORD = {  # what one dose unit is called, per category
    "Syrup": ["চামচ", "tsf", "tsp"], "Suspension": ["চামচ", "tsf"], "Drops": ["ফোঁটা", "drops"],
    "Inhaler": ["puff", "চাপ"], "Spray": ["puff", "spray"],
}

# --- Schedules ---------------------------------------------------------------------------

SCHEDULES = {
    "solid": [([1, 0, 1], 25), ([1, 1, 1], 18), ([0, 0, 1], 14), ([1, 0, 0], 14), ([1, 1, 1, 1], 3),
              ([0.5, 0, 0.5], 4), ([0, 0, 0.5], 2), ([2, 0, 2], 3), ([1, 1, 0], 2), ([0.5, 0.5, 0.5], 1)],
    "liquid": [([1, 1, 1], 30), ([2, 2, 2], 20), ([1, 0, 1], 20), ([2, 0, 2], 15), ([0.5, 0.5, 0.5], 8), ([1, 1, 1, 1], 4)],
    "drops": [([1, 1, 1], 25), ([2, 2, 2], 25), ([2, 2, 2, 2], 20), ([1, 0, 1], 15), ([1, 1, 1, 1], 15)],
    "topical": [([1, 0, 1], 50), ([1, 1, 1], 25), ([0, 0, 1], 25)],
    "puff": [([2, 0, 2], 40), ([1, 0, 1], 40), ([1, 1, 1], 20)],
    "injection": [([1, 0, 0], 40), ([1, 0, 1], 40), ([1, 1, 1], 20)],
    "once": [([1, 0, 0], 50), ([0, 0, 1], 50)],
}
SCHEDULE_GROUP = {
    "Tablet": "solid", "Capsule": "solid", "Syrup": "liquid", "Suspension": "liquid", "Drops": "drops",
    "Cream": "topical", "Ointment": "topical", "Gel": "topical", "Inhaler": "puff", "Spray": "puff",
    "Injection": "injection", "Sachet": "once", "Suppository": "once",
}

ABBREVIATIONS = {
    (1, 0, 1): ["BD", "bd", "BID", "দিনে ২ বার", "twice daily", "12 hourly", "১২ ঘণ্টা পর পর"],
    (1, 1, 1): ["TDS", "tds", "TID", "দিনে ৩ বার", "3 times daily", "8 hourly", "৮ ঘণ্টা পর পর"],
    (1, 1, 1, 1): ["QID", "qid", "দিনে ৪ বার", "6 hourly", "৬ ঘণ্টা পর পর"],
    (1, 0, 0): ["OD", "od", "দিনে ১ বার", "সকালে ১টা", "once daily"],
    (0, 0, 1): ["HS", "hs", "রাতে ১টা", "at night", "রাতে শোয়ার আগে"],
}
TIMES_BN = {2: "২", 3: "৩", 4: "৪"}


def pick(rng: random.Random, weighted: list[tuple[object, int]]) -> object:
    items, weights = zip(*weighted)
    return rng.choices(items, weights=weights, k=1)[0]


def fmt_number(x: float, rng: random.Random, bangla: bool) -> str:
    if x == 0.5:
        return rng.choice(["½", "1/2"]) if not bangla else rng.choice(["½", "১/২"])
    s = str(int(x))
    return bn(s) if bangla else s


def render_plus(schedule: list[float], rng: random.Random, bangla: bool) -> str:
    sep = rng.choice(["+", "+", "+", "-", " + "])
    return sep.join(fmt_number(x, rng, bangla) for x in schedule)


def render_schedule(cat: str, schedule: list[float], rng: random.Random, bangla: bool) -> str:
    key = tuple(int(x) if float(x).is_integer() else x for x in schedule)
    units = UNIT_WORD.get(cat)
    uniform = len(set(x for x in schedule if x)) == 1
    nonzero = [x for x in schedule if x]
    if units and uniform and rng.random() < 0.7:
        amount = fmt_number(nonzero[0], rng, bangla)
        unit = rng.choice(units)
        shape = tuple(1 if x else 0 for x in schedule)
        if shape in ABBREVIATIONS and rng.random() < 0.5:
            return f"{amount} {unit} {rng.choice(ABBREVIATIONS[shape])}"
        if shape in {(1, 1, 1), (1, 0, 1), (1, 1, 1, 1)}:
            return f"{amount} {unit} করে দিনে {TIMES_BN[len(nonzero)]} বার"
        return f"{amount} {unit} করে {render_plus([1 if x else 0 for x in schedule], rng, bangla)}"
    if cat in {"Cream", "Ointment", "Gel"} and rng.random() < 0.6:
        if key == (0, 0, 1):
            return rng.choice(["রাতে লাগাবেন", "at night", "HS"])
        return f"দিনে {TIMES_BN[len(nonzero)]} বার লাগাবেন" if rng.random() < 0.6 else rng.choice(ABBREVIATIONS.get(key, ["BD"]))
    if key in ABBREVIATIONS and rng.random() < 0.35:
        return rng.choice(ABBREVIATIONS[key])
    return render_plus(schedule, rng, bangla)


# --- Timing, duration, as-needed ----------------------------------------------------------

AFTER = ["খাবার পরে", "খাবারের পর", "খাবারের পরে", "ভরা পেটে", "after meal", "after food", "pc", "(খাবার পর)", "(A/F)"]
BEFORE = ["খাবার আগে", "খাবারের আগে", "খাবারের ৩০ মিনিট আগে", "খালি পেটে", "before meal", "ac", "(খাবার আগে)", "(B/F)"]
ONGOING = ["চলবে", "continue", "cont.", "চলবে...", "(চলবে)"]
PRN = [("প্রয়োজনে", None), ("SOS", None), ("if needed", None), ("জ্বর হলে", "জ্বর হলে"), ("ব্যথা হলে", "ব্যথা হলে"),
       ("if fever", "if fever"), ("if pain", "if pain"), ("বমি হলে", "বমি হলে"), ("পাতলা পায়খানা হলে", "পাতলা পায়খানা হলে")]
DAYS = [(3, 6), (5, 14), (7, 16), (10, 8), (14, 10), (15, 4), (21, 3), (30, 18), (60, 5), (90, 8)]
WEEKS_MONTHS = {7: ["১ সপ্তাহ", "1 week"], 14: ["২ সপ্তাহ", "2 weeks"], 30: ["১ মাস", "1 month"],
                60: ["২ মাস", "2 months"], 90: ["৩ মাস", "3 months"], 21: ["৩ সপ্তাহ", "3 weeks"]}


def render_days(days: int, rng: random.Random, bangla: bool) -> str:
    if days in WEEKS_MONTHS and rng.random() < 0.5:
        return rng.choice(WEEKS_MONTHS[days])
    n = bn(str(days)) if bangla else str(days)
    return rng.choice([f"{n} দিন", f"{n} days", f"x {n}d", f"x{n} days", f"for {n} days", f"- {n} দিন", f"{n} দিন চলবে"])


# --- Brand and strength -------------------------------------------------------------------

def typo(word: str, rng: random.Random) -> str:
    if len(word) < 5:
        return word
    i = rng.randrange(1, len(word) - 1)
    kind = rng.choice(["drop", "swap", "double"])
    if kind == "drop":
        return word[:i] + word[i + 1 :]
    if kind == "swap":
        return word[:i] + word[i + 1] + word[i] + word[i + 2 :]
    return word[:i] + word[i] + word[i:]


def render_brand(brand: str, rng: random.Random) -> tuple[str, bool]:
    """Returns the text and whether it was misspelled."""
    r = rng.random()
    if r < 0.6:
        return brand, False
    if r < 0.8:
        return brand.lower(), False
    if r < 0.9:
        return brand.upper(), False
    first, _, rest = brand.partition(" ")
    return (typo(first, rng) + (" " + rest if rest else "")), True


SIMPLE_STRENGTH = re.compile(r"^(\d+(?:\.\d+)?)\s*(mg|mcg|gm|g|iu|ml|%)$", re.IGNORECASE)


def render_strength(strength: str, cat: str, rng: random.Random, bangla: bool) -> tuple[str, str | None]:
    """(text on the line, label). Only plain single-ingredient strengths are written out."""
    m = SIMPLE_STRENGTH.match(strength.strip())
    if not m or cat not in {"Tablet", "Capsule", "Injection"} or rng.random() < 0.35:
        return "", None
    number, unit = m.group(1), m.group(2).lower()
    label = f"{number} {unit}"
    shown = bn(number) if bangla else number
    return rng.choice([f"{shown}{unit}", f"{shown} {unit}", shown, shown]), label


# --- One medicine ---------------------------------------------------------------------------

@dataclass
class Rendered:
    text: str
    product: Product
    brand_text: str
    misspelled: bool
    label: dict


def render_med(product: Product, brand_name: str, generic: str, cat: str, rng: random.Random) -> Rendered:
    bangla = rng.random() < 0.25
    prefix, form_label = ("", None)
    if rng.random() < 0.85:
        prefix, form_label = rng.choice(PREFIXES[cat])
    brand_text, misspelled = render_brand(brand_name, rng)
    strength_text, strength_label = render_strength(product.strength, cat, rng, bangla)

    prn_text, prn_note = ("", None)
    is_prn = cat in {"Tablet", "Capsule", "Suppository", "Syrup"} and rng.random() < 0.12
    if is_prn:
        prn_text, prn_note = rng.choice(PRN)

    schedule = list(pick(rng, SCHEDULES[SCHEDULE_GROUP[cat]]))
    if is_prn and rng.random() < 0.4:
        schedule = None
    schedule_text = render_schedule(cat, schedule, rng, bangla) if schedule else ""

    timing, timing_text = None, ""
    if cat in {"Tablet", "Capsule", "Syrup", "Suspension", "Sachet"} and rng.random() < 0.7:
        if rng.random() < 0.7:
            timing, timing_text = "after_food", rng.choice(AFTER)
        else:
            timing, timing_text = "before_food", rng.choice(BEFORE)

    days, ongoing, duration_text = None, False, ""
    r = rng.random()
    if is_prn:
        r = 1.0 if rng.random() < 0.6 else r
    if r < 0.7:
        days = int(pick(rng, DAYS))
        duration_text = render_days(days, rng, bangla)
    elif r < 0.85:
        ongoing, duration_text = True, rng.choice(ONGOING)

    note = prn_note
    route_text = ""
    if cat == "Injection" and rng.random() < 0.7:
        route = rng.choice(["IV", "IM", "SC"])
        route_text, note = route, route

    parts = [prefix, brand_text, strength_text, route_text]
    tail = [schedule_text, timing_text, prn_text, duration_text]
    if timing_text and rng.random() < 0.3:  # sometimes timing comes before the schedule
        tail = [timing_text, schedule_text, prn_text, duration_text]
    sep = rng.choice([" ", " ", " ", " - ", " -- "])
    text = " ".join(p for p in parts if p) + (sep if any(tail) else "") + " ".join(t for t in tail if t)
    text = re.sub(r"\s+", " ", text).strip()

    label = med(
        brand=brand_name, generic=generic, strength=strength_label, form=form_label,
        schedule=schedule, timing=timing, days=days, ongoing=ongoing, prn=is_prn, note=note,
    )
    return Rendered(text=text, product=product, brand_text=brand_text, misspelled=misspelled, label=label)


# --- Lines ---------------------------------------------------------------------------------

def eligible_products(index: DrugIndex) -> dict[str, list[tuple[Product, str, str]]]:
    """(product, brand label, generic label) by form category.

    Only a brand's primary medicine is used (see Brand.primary_key), and the label is the
    generic exactly as the candidate line shows it, so answer and candidates always agree.
    """
    by_cat: dict[str, list[tuple[Product, str, str]]] = {c: [] for c in CATEGORY_WEIGHTS}
    for brand in index.brands.values():
        if len(brand.name) < 3:
            continue
        primary, label = brand.primary_key, brand.primary_generic
        for p in brand.products:
            cat = form_category(p.form)
            if cat and generic_key(p.generic) == primary:
                by_cat[cat].append((p, brand.name, label))
    return by_cat


def make_line(index: DrugIndex, by_cat: dict[str, list[tuple[Product, str, str]]], rng: random.Random) -> dict | None:
    n = pick(rng, [(1, 72), (2, 22), (3, 6)])
    rendered: list[Rendered] = []
    for _ in range(int(n)):
        cat = str(pick(rng, list(CATEGORY_WEIGHTS.items())))
        if not by_cat[cat]:
            return None
        product, brand_name, generic = rng.choice(by_cat[cat])
        rendered.append(render_med(product, brand_name, generic, cat, rng))
    if len({brand_key(r.product.brand) for r in rendered}) != len(rendered):
        return None
    joiner = rng.choice([", ", "; ", " | ", ", "])
    line = joiner.join(r.text for r in rendered)

    found = index.search(line)
    candidate_keys = {brand_key(b.name) for b, _ in found}
    meds = []
    for r in rendered:
        label = dict(r.label)
        if brand_key(r.product.brand) not in candidate_keys:
            # Retrieval missed it: the honest answer keeps the brand as written, generic unknown.
            label["brand"], label["generic"] = r.brand_text, None
            if label["strength"] and not SIMPLE_STRENGTH.match(label["strength"]):
                label["strength"] = None
        meds.append(label)
    return example(line, [b.describe() for b, _ in found], meds)


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--train", type=int, default=1500)
    parser.add_argument("--val", type=int, default=150)
    parser.add_argument("--seed", type=int, default=7)
    args = parser.parse_args()

    rng = random.Random(args.seed)
    index = DrugIndex.load()
    by_cat = eligible_products(index)
    print("eligible products:", {k: len(v) for k, v in by_cat.items()})

    seen: set[str] = set()
    rows: list[dict] = []
    while len(rows) < args.train + args.val:
        ex = make_line(index, by_cat, rng)
        if ex is None:
            continue
        line = ex["messages"][1]["content"].rsplit("Line: ", 1)[1]
        if line in seen:
            continue
        seen.add(line)
        rows.append(ex)

    for name, part in (("train", rows[: args.train]), ("val", rows[args.train :])):
        path = OUT_DIR / f"{name}.jsonl"
        with path.open("w", encoding="utf-8") as f:
            for ex in part:
                f.write(json.dumps(ex, ensure_ascii=False) + "\n")
        print(f"{name}: {len(part)} -> {path}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
