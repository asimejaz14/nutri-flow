"""Internal natural-language food entry parser. No external services; never invents nutrition."""
from __future__ import annotations

import re
from dataclasses import dataclass, field

from rapidfuzz import fuzz, process

from app.services.units import UNIT_ALIASES, normalize_unit

NUMBER_WORDS = {
    "a": 1, "an": 1, "one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6, "seven": 7, "eight": 8,
    "nine": 9, "ten": 10, "eleven": 11, "twelve": 12, "half": 0.5, "quarter": 0.25, "couple": 2, "few": 3,
    "dozen": 12, "single": 1, "double": 2,
}
FILLER = re.compile(
    r"\b(i|ive|i've|had|have|ate|eaten|eat|drank|drink|for|breakfast|lunch|dinner|snack|today|then|also|with|some|of|my|the|about|around|approx|approximately|like)\b",
    re.I,
)
SPLIT = re.compile(r"\s*(?:,|;|\+|\n|\band\b|\bwith\b|\bplus\b|&)\s*", re.I)
NUM = r"(\d+\s+\d+\s*/\s*\d+|\d+\s*/\s*\d+|\d+(?:[.,]\d+)?)"
UNIT_WORDS = sorted(UNIT_ALIASES.keys(), key=len, reverse=True)
UNIT_RE = "|".join(re.escape(u) for u in UNIT_WORDS)


@dataclass
class MatchCandidate:
    food_id: int
    name: str
    score: float
    kind: str = "food"  # food | recipe


@dataclass
class ParsedItem:
    raw: str
    query: str
    quantity: float | None
    unit: str | None
    status: str  # matched | needs_quantity | ambiguous | unknown
    candidates: list[MatchCandidate] = field(default_factory=list)


def _parse_number(tok: str) -> float | None:
    tok = tok.strip().replace(",", ".")
    m = re.fullmatch(r"(\d+)\s+(\d+)\s*/\s*(\d+)", tok)
    if m:
        return int(m[1]) + int(m[2]) / int(m[3])
    m = re.fullmatch(r"(\d+)\s*/\s*(\d+)", tok)
    if m:
        return int(m[1]) / int(m[2]) if int(m[2]) else None
    try:
        return float(tok)
    except ValueError:
        return None


def singularize(word: str) -> str:
    w = word.lower()
    if len(w) > 4 and w.endswith("ies"):
        return w[:-3] + "y"
    if len(w) > 4 and w.endswith(("oes", "ses", "xes", "ches", "shes")):
        return w[:-2]
    if len(w) > 3 and w.endswith("s") and not w.endswith("ss"):
        return w[:-1]
    return w


def extract_quantity(segment: str) -> tuple[float | None, str | None, str]:
    """Return (quantity, unit, remaining text)."""
    s = segment.strip().lower()
    s = re.sub(r"(\d)(?=[a-z])", r"\1 ", s)  # "150g" -> "150 g"
    qty: float | None = None
    unit: str | None = None

    m = re.match(rf"^{NUM}\s*(?:({UNIT_RE})\b)?\s*(?:of\s+)?(.*)$", s)
    if m:
        qty = _parse_number(m[1])
        unit = m[2]
        s = m[3]
    else:
        words = s.split()
        if words and words[0] in NUMBER_WORDS:
            qty = float(NUMBER_WORDS[words[0]])
            words = words[1:]
            if words and words[0] in ("and",):
                words = words[1:]
            if words and words[0] in ("half", "a") and len(words) > 1 and words[1] == "half":
                qty += 0.5
                words = words[2:]
            s = " ".join(words)
            m2 = re.match(rf"^({UNIT_RE})\b\s*(?:of\s+)?(.*)$", s)
            if m2:
                unit, s = m2[1], m2[2]
    # trailing quantity: "beef 150g", "rice 1 cup"
    if qty is None:
        m3 = re.match(rf"^(.*?)\s+{NUM}\s*({UNIT_RE})?$", s)
        if m3:
            s, qty, unit = m3[1], _parse_number(m3[2]), m3[3]
    s = FILLER.sub(" ", s)
    s = re.sub(r"[^a-z0-9\s\-']", " ", s)
    s = re.sub(r"\s+", " ", s).strip()
    return qty, (normalize_unit(unit) if unit else None), s


def split_entry(text: str) -> list[str]:
    text = re.sub(r"\b(i|i've|ive)\s+(ate|had|drank)\b", ",", text, flags=re.I)
    parts = [p.strip() for p in SPLIT.split(text) if p and p.strip()]
    # Re-join "one and a half" which the 'and' split breaks apart
    merged: list[str] = []
    for p in parts:
        if merged and re.fullmatch(r"(a\s+)?half(\s+.*)?", p, re.I) and re.fullmatch(r"(one|\d+)", merged[-1].strip(), re.I):
            merged[-1] = f"{merged[-1]} and {p}"
        else:
            merged.append(p)
    return merged


def _score(q: str, key: str, **_) -> float:
    # ratio for whole-string similarity; token_set (slightly discounted) lets "daal" match "daal masoor ..." while
    # rejecting partial substrings like "gloopfruit" -> "fruit" that WRatio over-rewards.
    return max(fuzz.ratio(q, key), 0.95 * fuzz.token_set_ratio(q, key))


MATCH_THRESHOLD = 72


def match_food(query: str, choices: dict[str, tuple[int, str, str]], limit: int = 5) -> list[MatchCandidate]:
    """choices: lowercased searchable string -> (id, display name, kind)."""
    if not query:
        return []
    q = " ".join(singularize(w) for w in query.split())
    results = process.extract(q, list(choices.keys()), scorer=_score, limit=limit * 8)
    best: dict[tuple[str, int], tuple[float, int, MatchCandidate]] = {}
    for key, score, _ in results:
        fid, name, kind = choices[key]
        if q == key:
            score = 100.0
        cand = (float(score), -len(key), MatchCandidate(fid, name, float(score), kind))
        k = (kind, fid)
        if k not in best or cand[:2] > best[k][:2]:
            best[k] = cand
    ranked = sorted(best.values(), key=lambda c: (c[0], c[1]), reverse=True)
    return [c[2] for c in ranked[:limit]]


def parse_entry(text: str, choices: dict[str, tuple[int, str, str]]) -> list[ParsedItem]:
    items: list[ParsedItem] = []
    for seg in split_entry(text):
        qty, unit, query = extract_quantity(seg)
        if not query:
            continue
        cands = match_food(query, choices)
        top = cands[0].score if cands else 0
        if top < MATCH_THRESHOLD:
            status = "unknown"
        elif qty is None:
            status = "needs_quantity"
        elif len(cands) > 1 and top < 85 and cands[1].score > top - 3:
            status = "ambiguous"
        else:
            status = "matched"
        items.append(ParsedItem(seg, query, qty, unit, status, cands if top >= MATCH_THRESHOLD else cands[:3]))
    return items
