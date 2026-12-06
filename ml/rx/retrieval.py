"""Drug candidate retrieval: the "R" in the retrieval-augmented parser.

Given a prescription line, find the drug-list brands it most likely mentions. The model then
picks from these candidates instead of recalling ~25k brands from memory.

Scoring mirrors PostgreSQL pg_trgm `word_similarity(brand, line)`, which the backend uses in
production: the share of the brand's trigrams found in the best-matching run of words in the
line. Keeping the two in step means the model sees the same kind of candidate list in training
and in use.
"""

from __future__ import annotations

import csv
import re
import unicodedata
from collections import defaultdict
from dataclasses import dataclass, field
from pathlib import Path

DRUGS_CSV = Path(__file__).resolve().parents[1] / "data" / "drugs.csv"

#: A brand needs at least this word similarity to count as a candidate.
MIN_SCORE = 0.5
#: How many brands the model is shown.
MAX_CANDIDATES = 8
#: Words that are never part of a brand name, so they never anchor a match.
STOPWORDS = {
    "tab", "tabs", "cap", "caps", "syp", "syr", "susp", "inj", "oint", "cream", "drop", "drops",
    "mg", "mcg", "ml", "gm", "g", "iu", "bd", "bid", "tds", "tid", "qid", "od", "hs", "sos",
    "days", "day", "d", "x", "after", "before", "meal", "meals", "food", "daily", "times",
    "if", "needed", "and", "with", "for", "pc", "ac", "continue", "cont", "month", "months",
    "week", "weeks", "tsf", "tsp", "spoon", "e", "eye", "nasal", "spray", "gel", "lotion",
    "at", "night", "morning", "noon", "evening", "bedtime", "breakfast", "lunch", "dinner",
    "every", "hourly", "hrly", "hours", "hour", "once", "twice", "thrice", "tablet", "tablets",
    "capsule", "capsules", "syrup", "drop", "puff", "puffs", "apply", "both", "eyes", "then", "stat",
    "repeat", "when", "one", "two", "three", "take", "a", "the", "of", "to", "per", "maximum",
    "fever", "pain", "rx", "ped", "supp", "sach", "sachet", "inh", "inhaler", "ointment", "crm",
    "iv", "im", "sc", "single", "dose", "ds", "qds", "wks",
    "not", "total", "from", "cycle", "severe", "chest", "rectally", "vomiting", "nausea",
}

_WORD = re.compile(r"[^\W_]+", re.UNICODE)


def normalize(text: str) -> str:
    return unicodedata.normalize("NFKC", text).lower()


def words(text: str) -> list[str]:
    return _WORD.findall(normalize(text))


def word_trigrams(word: str) -> set[str]:
    padded = f"  {word} "
    return {padded[i : i + 3] for i in range(len(padded) - 2)}


def trigrams(text: str) -> set[str]:
    out: set[str] = set()
    for w in words(text):
        out |= word_trigrams(w)
    return out


_NUMBERISH = re.compile(r"^\d+([.,]\d+)*[a-z%]*$")


def is_content(word: str) -> bool:
    """A word that can be part of a brand name: not an instruction word, number or strength."""
    return word not in STOPWORDS and not _NUMBERISH.match("".join(str(unicodedata.digit(c)) if c.isdigit() else c for c in word))


def content_words(text: str) -> list[str]:
    return [w for w in words(text) if is_content(w)]


_FORM_TAIL = re.compile(
    r"(\s+(f\.?\s?c\.?|film[- ]coated|tablets?|capsules?|syrup|suspension|ointment|cream|gel|"
    r"injection|drops?|inhaler|sachet))+$",
    re.IGNORECASE,
)


def display_name(names: list[str]) -> str:
    """The shortest clean spelling among a brand's registry names, preferring proper casing."""
    cleaned = [(_FORM_TAIL.sub("", n).strip() or n) for n in names]
    return min(cleaned, key=lambda n: (n.islower() or n.isupper(), len(n), n))


_STRENGTH_TOKEN = re.compile(r"^\d+([.,]\d+)*(mg|mcg|g|gm|ml|iu|%)?$")


def _ascii_digits(word: str) -> str:
    return "".join(str(unicodedata.digit(c)) if c.isdigit() else c for c in word)


def brand_key(name: str) -> str:
    """Brand identity: 'Seclo 20', 'SECLO' and 'Seclo Capsule' are one brand.

    Only strength numbers and trailing form words are dropped. Letters stay, because they
    tell brands apart: 'B-Cef' (cetirizine) is not 'Cef' (cefixime), 'Hepa-B' is not 'Hepa'.
    """
    base = _FORM_TAIL.sub("", name).strip() or name
    key = " ".join(w for w in words(base) if not _STRENGTH_TOKEN.match(_ascii_digits(w)))
    return key or " ".join(words(name))


def word_similarity(needle: str, haystack_words: list[str]) -> float:
    """pg_trgm-style word similarity of `needle` against the best run of words in the haystack."""
    target = trigrams(needle)
    if not target or not haystack_words:
        return 0.0
    span = max(1, len(words(needle)))
    best = 0.0
    for start in range(len(haystack_words)):
        acc: set[str] = set()
        for end in range(start, min(len(haystack_words), start + span + 1)):
            acc |= word_trigrams(haystack_words[end])
            score = len(target & acc) / len(target)
            if score > best:
                best = score
    return best


#: Salt, ester and hydrate words: "Cetirizine Hydrochloride" and "Cetirizine Dihydrochloride"
#: are the same medicine for a prescription, so they share one generic key.
SALT_WORDS = {
    "hydrochloride", "dihydrochloride", "hcl", "sodium", "potassium", "calcium", "magnesium",
    "besilate", "besylate", "maleate", "fumarate", "tartrate", "succinate", "mesylate", "mesilate",
    "acetate", "trihydrate", "monohydrate", "dihydrate", "hydrate", "sulphate", "sulfate",
    "phosphate", "hyclate", "propionate", "dipropionate", "valerate", "furoate", "medoxomil",
    "axetil", "bitartrate", "disodium", "bromide", "usp", "bp", "anhydrous", "hydrobromide",
}

#: Dosage-form words -> the form label used in answers and candidate lines.
FORM_RULES = [
    ("inhal", "Inhaler"), ("aerosol", "Inhaler"), ("suppositor", "Suppository"),
    ("drop", "Drops"), ("injection", "Injection"), ("infusion", "Injection"),
    ("suspension", "Suspension"), ("syrup", "Syrup"), ("oral solution", "Syrup"), ("elixir", "Syrup"),
    ("capsule", "Capsule"), ("tablet", "Tablet"), ("cream", "Cream"), ("ointment", "Ointment"),
    ("gel", "Gel"), ("spray", "Spray"), ("sachet", "Sachet"),
]


def form_category(form: str) -> str | None:
    f = form.lower()
    for needle, cat in FORM_RULES:
        if needle in f:
            return cat
    return None


_QUALIFIER = re.compile(r"\s*\([^)]*\)")


def strip_qualifier(name: str) -> str:
    """'Paracetamol (IV Infusion)' -> 'Paracetamol'. Keeps the name if nothing would remain."""
    stripped = re.sub(r"\s+", " ", _QUALIFIER.sub("", name)).strip()
    return stripped or name.strip()


def ingredient_key(name: str) -> str:
    name = strip_qualifier(name)
    tokens = [t for t in words(name) if t not in SALT_WORDS]
    return " ".join(tokens) if tokens else " ".join(words(name))


def generic_key(generic: str) -> str:
    """Order- and salt-insensitive key: 'Paracetamol + Caffeine' == 'Caffeine + Paracetamol'."""
    parts = [ingredient_key(p) for p in re.split(r"\s*\+\s*", generic) if p.strip()]
    return " + ".join(sorted(p for p in parts if p))


@dataclass(frozen=True)
class Product:
    brand: str
    generic: str
    strength: str
    form: str


@dataclass
class Brand:
    """All products sold under one brand name (a brand can come in several strengths and forms)."""

    name: str
    products: list[Product] = field(default_factory=list)

    def _groups(self) -> dict[str, list[Product]]:
        groups: dict[str, list[Product]] = defaultdict(list)
        for p in self.products:
            groups[generic_key(p.generic)].append(p)
        return groups

    @property
    def generics(self) -> list[str]:
        """Distinct medicines under this brand (salt spellings merged), primary first."""
        groups = self._groups()
        primary = self.primary_key
        ordered = sorted(groups, key=lambda k: (k != primary, k))
        return [self._display(groups[k]) for k in ordered]

    @property
    def primary_key(self) -> str:
        """The plain brand's medicine: fewest ingredients, then most products.

        A bare brand ("Napa") is the base product; combinations carry their own names
        ("Napa Extra"), even where a registry row files a combination under the bare name.
        """
        groups = self._groups()
        return min(groups, key=lambda k: (k.count("+"), -len(groups[k]), k))

    @property
    def primary_generic(self) -> str:
        return self._display(self._groups()[self.primary_key])

    @staticmethod
    def _display(products: list[Product]) -> str:
        names: dict[str, int] = defaultdict(int)
        for p in products:
            names[strip_qualifier(p.generic)] += 1
        return min(names, key=lambda n: (-names[n], len(n)))

    def describe(self) -> str:
        """One candidate line for the prompt: brand | generic(s) | strengths | forms."""
        primary = self._groups()[self.primary_key]
        strengths = sorted({p.strength for p in primary if p.strength}, key=lambda s: (len(s), s))[:6]
        forms = sorted({c for p in self.products if (c := form_category(p.form))})
        return f"{self.name} | {' / '.join(self.generics)} | {', '.join(strengths) or '-'} | {', '.join(forms) or '-'}"


class DrugIndex:
    def __init__(self, products: list[Product]) -> None:
        self.brands: dict[str, Brand] = {}
        names: dict[str, set[str]] = defaultdict(set)
        for p in products:
            k = brand_key(p.brand)
            self.brands.setdefault(k, Brand(name=p.brand)).products.append(p)
            names[k].add(p.brand)
        for k, brand in self.brands.items():
            brand.name = display_name(sorted(names[k]))
        self._by_trigram: dict[str, set[str]] = defaultdict(set)
        self._trigram_count: dict[str, int] = {}
        for k in self.brands:
            tg = trigrams(k)
            self._trigram_count[k] = len(tg)
            for t in tg:
                self._by_trigram[t].add(k)

    @classmethod
    def load(cls, path: Path = DRUGS_CSV) -> "DrugIndex":
        with path.open(encoding="utf-8", newline="") as f:
            rows = [Product(r["brand"], r["generic"], r["strength"], r["form"]) for r in csv.DictReader(f)]
        return cls(rows)

    def lookup(self, name: str) -> Brand | None:
        return self.brands.get(brand_key(name))

    def search(self, line: str, limit: int = MAX_CANDIDATES, min_score: float = MIN_SCORE) -> list[tuple[Brand, float]]:
        content = content_words(line)
        if not content:
            return []
        line_trigrams: set[str] = set()
        for w in content:
            line_trigrams |= word_trigrams(w)
        # Shared trigrams with the whole line bound the score from above, so only brands that
        # could reach min_score get the exact (slower) word-by-word scoring.
        shared: dict[str, int] = defaultdict(int)
        for t in line_trigrams:
            for k in self._by_trigram.get(t, ()):
                shared[k] += 1
        # One- or two-letter names ("T", "C-2") would match stray letters on any line.
        pool = [k for k, n in shared.items() if n / self._trigram_count[k] >= min_score and len(k.replace(" ", "")) >= 3]
        scored = []
        for k in pool:
            score = word_similarity(k, content)
            if score >= min_score:
                # Ties go to the longer, more specific name: "Elcess" beats "At".
                scored.append((score, len(k), k))
        scored.sort(reverse=True)
        return [(self.brands[k], s) for s, _, k in scored[:limit]]
