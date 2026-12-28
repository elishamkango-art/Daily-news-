"""Decide an article's category and region.

Every article gets:
  region    : 'malawi' | 'africa' | 'world'   (where the story is about)
  category  : one of the 8 category slugs

Category rule:
  1. If the whole source feed is about one topic (source.topic), use that topic.
  2. Otherwise look for topic keywords in the headline/snippet.
     (tech, business, education, science, sports). Needs a clear signal.
  3. Otherwise use the geographic category: malawi / africa / international.

Region rule:
  * Malawian sources are always 'malawi'.
  * Any other source: a mention of Malawi places makes it 'malawi'.
  * World-region sources: a mention of an African country/body makes it 'africa'.
"""

from __future__ import annotations

import re

from .sources import Source

GEO_CATEGORY = {"malawi": "malawi", "africa": "africa", "world": "international"}

MALAWI_TERMS = [
    "malawi", "malawian", "malawians", "lilongwe", "blantyre", "mzuzu", "zomba",
    "kasungu", "mangochi", "salima", "nkhotakota", "karonga", "lake malawi",
    "kwacha", "reserve bank of malawi", "mutharika", "chakwera",
]

AFRICA_TERMS = [
    "africa", "african", "african union", "sadc", "ecowas", "nigeria", "nigerian", "kenya", "kenyan",
    "south africa", "south african", "ghana", "ghanaian", "ethiopia", "ethiopian", "tanzania",
    "tanzanian", "uganda", "ugandan", "zambia", "zambian", "zimbabwe", "zimbabwean",
    "mozambique", "mozambican", "botswana", "namibia", "angola", "congo", "drc", "rwanda",
    "burundi", "sudan", "somalia", "egypt", "egyptian", "morocco", "algeria", "tunisia", "libya",
    "senegal", "cameroon", "ivory coast", "mali", "niger", "chad", "madagascar", "sahel",
    "lesotho", "eswatini", "mauritius", "liberia", "sierra leone", "gambia", "togo", "benin",
    "burkina faso", "eritrea", "djibouti", "gabon",
]

# Case-insensitive topic words (matched as whole words / phrases).
TOPIC_TERMS: dict[str, list[str]] = {
    "sports": [
        "football", "soccer", "premier league", "champions league", "afcon", "fifa", "caf",
        "match", "goal", "striker", "coach", "tournament", "world cup", "olympic", "olympics",
        "cricket", "rugby", "tennis", "athletics", "netball", "boxing", "formula 1", "f1",
        "league", "scorchers", "flames", "stadium", "sports", "athlete", "medal", "fixture",
    ],
    "tech": [
        "artificial intelligence", "chatbot", "machine learning", "software", "app", "apps",
        "smartphone", "startup", "start-up", "cyber", "cybersecurity", "hackers", "internet",
        "broadband", "5g", "digital", "fintech", "mobile money", "technology", "chip", "chips",
        "robot", "robots", "openai", "google", "microsoft", "tech", "online platform", "data centre",
        "social media", "tiktok", "satellite", "starlink",
    ],
    "business": [
        "economy", "economic", "inflation", "interest rate", "imf", "world bank", "budget",
        "bank", "banks", "market", "markets", "stock", "shares", "investment", "investors",
        "trade", "tariff", "tariffs", "gdp", "forex", "exchange rate", "revenue", "profit",
        "company", "companies", "tobacco", "exports", "imports", "fuel prices", "debt",
        "business", "businesses", "price", "prices", "tax", "taxes", "mining", "agribusiness",
    ],
    "education": [
        "school", "schools", "university", "universities", "student", "students", "teacher",
        "teachers", "exam", "exams", "maneb", "curriculum", "scholarship", "scholarships",
        "education", "college", "classroom", "pupils", "tuition", "literacy", "unima",
        "graduates", "graduation", "learners",
    ],
    "science": [
        "scientists", "scientist", "research", "researchers", "study finds", "climate change",
        "space", "nasa", "esa", "telescope", "species", "fossil", "dna", "genome", "vaccine",
        "vaccines", "physics", "biology", "astronomy", "planet", "asteroid", "discovery",
        "innovation", "innovators", "laboratory", "malaria", "medical research", "clinical trial",
        "renewable", "solar", "ecosystem", "biodiversity",
    ],
}

# Acronyms that must be matched in capitals only (AI, ICT, ...).
TOPIC_ACRONYMS: dict[str, list[str]] = {
    "tech": ["AI", "ICT", "IT", "GPT"],
    "business": ["RBM", "MRA", "SME", "SMEs", "FDI"],
    "education": ["MUST"],  # the university; lower-case "must" is an ordinary word
    "science": ["CERN"],
}

# Tie-break order when two topics score the same.
TOPIC_ORDER = ["sports", "tech", "science", "education", "business"]

TITLE_WEIGHT = 2
DESCRIPTION_WEIGHT = 1
MIN_SCORE = 2


def _compile(terms: list[str], flags: int = re.IGNORECASE) -> re.Pattern[str]:
    ordered = sorted(set(terms), key=len, reverse=True)
    return re.compile(r"(?<![\w])(?:" + "|".join(re.escape(t) for t in ordered) + r")(?![\w])", flags)


_MALAWI_RE = _compile(MALAWI_TERMS)
_AFRICA_RE = _compile(AFRICA_TERMS)
_TOPIC_RE = {topic: _compile(terms) for topic, terms in TOPIC_TERMS.items()}
_ACRONYM_RE = {topic: _compile(terms, 0) for topic, terms in TOPIC_ACRONYMS.items()}


def detect_region(title: str, description: str, source_region: str) -> str:
    if source_region == "malawi":
        return "malawi"
    text = f"{title} {description}"
    if _MALAWI_RE.search(text):
        return "malawi"
    if source_region == "world" and _AFRICA_RE.search(text):
        return "africa"
    return source_region


def detect_topic(title: str, description: str) -> str | None:
    best_topic: str | None = None
    best_score = 0
    for topic in TOPIC_ORDER:
        score = 0
        patterns = [_TOPIC_RE[topic]]
        if topic in _ACRONYM_RE:
            patterns.append(_ACRONYM_RE[topic])
        for pattern in patterns:
            score += TITLE_WEIGHT * len(set(m.group(0).lower() for m in pattern.finditer(title)))
            score += DESCRIPTION_WEIGHT * len(set(m.group(0).lower() for m in pattern.finditer(description)))
        if score > best_score:
            best_topic, best_score = topic, score
    return best_topic if best_score >= MIN_SCORE else None


def categorize(title: str, description: str, source: Source) -> tuple[str, str]:
    """Return (category_slug, region)."""
    region = detect_region(title, description, source.region)
    if source.topic:
        return source.topic, region
    topic = detect_topic(title, description)
    if topic:
        return topic, region
    return GEO_CATEGORY[region], region
