"""News source configuration.

To ADD a source: copy one Source(...) entry below, change the values, save.
To REMOVE a source: delete its entry, or set enabled=False.
No other file needs to change.

Rules for sources:
  * Prefer official RSS feeds. Do not scrape HTML unless the site's terms allow it.
  * Never guess feed URLs. Run `python -m scraper.verify_sources` to test them.
  * We store only headline, a short snippet, date, source name and the link back
    to the original article. Full articles are never copied.

region:  'malawi' | 'africa' | 'world'      (geographic focus of the source)
topic:   None, or one of 'tech', 'education', 'business', 'sports', 'science'
         (set it when the whole feed is about one topic; leave None for general feeds,
          where topics are detected from keywords)
priority: lower number = fetched first (Malawi first, then Africa, then world)

verification:
  'documented'       - the URL is published by the news organisation or a
                       reliable feed directory and was seen when this project was built
  'directory_listed' - the URL is listed in a public RSS directory, but it was not
                       fetched directly during development. Verify before relying on it
  'unverified'       - best known address; MUST be checked by running verify_sources
"""

from __future__ import annotations

from dataclasses import dataclass

REGIONS = ("malawi", "africa", "world")
TOPICS = ("tech", "education", "business", "sports", "science")
VERIFICATION_LEVELS = ("documented", "directory_listed", "unverified")


@dataclass(frozen=True)
class Source:
    slug: str
    name: str
    feed_url: str
    website_url: str
    region: str
    topic: str | None = None
    priority: int = 50
    enabled: bool = True
    verification: str = "unverified"
    notes: str = ""


SOURCES: list[Source] = [
    # ---------------------------------------------------------------- Malawi
    Source(
        slug="malawi24",
        name="Malawi24",
        feed_url="https://malawi24.com/feed/",
        website_url="https://malawi24.com",
        region="malawi",
        priority=1,
        verification="directory_listed",
        notes="WordPress feed listed on FeedSpot's Malawi RSS directory.",
    ),
    Source(
        slug="nyasa-times",
        name="Nyasa Times",
        feed_url="https://www.nyasatimes.com/feed/",
        website_url="https://www.nyasatimes.com",
        region="malawi",
        priority=2,
        verification="directory_listed",
        notes="Feed address used by the IPTC Metawatch crawler; not fetched directly here.",
    ),
    Source(
        slug="nation-online",
        name="Nation Online",
        feed_url="https://mwnation.com/feed/",
        website_url="https://mwnation.com",
        region="malawi",
        priority=3,
        verification="directory_listed",
        notes="Listed on FeedSpot as the Nation Publications Limited feed.",
    ),
    Source(
        slug="times-360-malawi",
        name="Times 360 Malawi",
        feed_url="https://times.mw/feed/",
        website_url="https://times.mw",
        region="malawi",
        priority=4,
        verification="directory_listed",
        notes="Listed on FeedSpot. Also appears on follow.it as The Times Group.",
    ),
    Source(
        slug="ips-malawi",
        name="Inter Press Service (Malawi)",
        feed_url="https://www.ipsnews.net/topics/malawi/feed/",
        website_url="https://www.ipsnews.net/topics/malawi/",
        region="malawi",
        priority=5,
        verification="documented",
        notes="Topic feed published by IPS (news agency). Development and climate focus.",
    ),
    # ---------------------------------------------------------------- Africa
    Source(
        slug="bbc-africa",
        name="BBC News Africa",
        feed_url="https://feeds.bbci.co.uk/news/world/africa/rss.xml",
        website_url="https://www.bbc.com/news/world/africa",
        region="africa",
        priority=10,
        verification="documented",
        notes="Official BBC feed. BBC feeds are for personal, non-commercial use; we link back.",
    ),
    # ----------------------------------------------------------------- World
    Source(
        slug="bbc-world",
        name="BBC News World",
        feed_url="https://feeds.bbci.co.uk/news/world/rss.xml",
        website_url="https://www.bbc.com/news/world",
        region="world",
        priority=20,
        verification="documented",
    ),
    Source(
        slug="al-jazeera",
        name="Al Jazeera",
        feed_url="https://www.aljazeera.com/xml/rss/all.xml",
        website_url="https://www.aljazeera.com",
        region="world",
        priority=21,
        verification="documented",
        notes="Al Jazeera's single official English feed; topics are detected from keywords.",
    ),
    # ---------------------------------------------------------------- Topics
    Source(
        slug="bbc-technology",
        name="BBC News Technology",
        feed_url="https://feeds.bbci.co.uk/news/technology/rss.xml",
        website_url="https://www.bbc.com/innovation/technology",
        region="world",
        topic="tech",
        priority=30,
        verification="documented",
    ),
    Source(
        slug="bbc-business",
        name="BBC News Business",
        feed_url="https://feeds.bbci.co.uk/news/business/rss.xml",
        website_url="https://www.bbc.com/business",
        region="world",
        topic="business",
        priority=31,
        verification="documented",
    ),
    Source(
        slug="bbc-education",
        name="BBC News Education",
        feed_url="https://feeds.bbci.co.uk/news/education/rss.xml",
        website_url="https://www.bbc.com/news/education",
        region="world",
        topic="education",
        priority=32,
        verification="documented",
        notes="UK-focused education coverage. Replace with an African education feed if you find one.",
    ),
    Source(
        slug="bbc-science",
        name="BBC News Science & Environment",
        feed_url="https://feeds.bbci.co.uk/news/science_and_environment/rss.xml",
        website_url="https://www.bbc.com/news/science_and_environment",
        region="world",
        topic="science",
        priority=33,
        verification="documented",
    ),
    Source(
        slug="bbc-sport",
        name="BBC Sport",
        feed_url="https://feeds.bbci.co.uk/sport/rss.xml",
        website_url="https://www.bbc.com/sport",
        region="world",
        topic="sports",
        priority=34,
        verification="unverified",
        notes="BBC says most Sport sections have feeds at /sport/<section>/rss.xml. Check the top-level one with verify_sources.",
    ),
]

# Sources we deliberately did NOT add (documented so nobody wastes time):
#   * Reuters - has no official RSS feed. Third-party scrapers/Google News wrappers
#     may break its terms, so it is not included.
#   * Associated Press (AP) - no free public RSS feed; AP content needs a licence.
#   * allAfrica - content is syndicated under licence; not suitable for redistribution.


def validate_sources(sources: list[Source]) -> None:
    """Raise ValueError if the source list has mistakes. Run at startup and in tests."""
    problems: list[str] = []
    seen_slugs: set[str] = set()
    seen_urls: set[str] = set()
    for s in sources:
        if not s.slug or not all(c.islower() or c.isdigit() or c == "-" for c in s.slug):
            problems.append(f"{s.slug!r}: slug must be lowercase letters, digits and dashes.")
        if s.slug in seen_slugs:
            problems.append(f"{s.slug}: duplicate slug.")
        seen_slugs.add(s.slug)
        if s.feed_url in seen_urls:
            problems.append(f"{s.slug}: duplicate feed_url.")
        seen_urls.add(s.feed_url)
        if not s.feed_url.startswith("https://"):
            problems.append(f"{s.slug}: feed_url must use https://")
        if not s.website_url.startswith("https://"):
            problems.append(f"{s.slug}: website_url must use https://")
        if s.region not in REGIONS:
            problems.append(f"{s.slug}: region must be one of {REGIONS}.")
        if s.topic is not None and s.topic not in TOPICS:
            problems.append(f"{s.slug}: topic must be None or one of {TOPICS}.")
        if s.verification not in VERIFICATION_LEVELS:
            problems.append(f"{s.slug}: verification must be one of {VERIFICATION_LEVELS}.")
    if problems:
        raise ValueError("Invalid source configuration:\n - " + "\n - ".join(problems))


def enabled_sources(sources: list[Source] | None = None) -> list[Source]:
    return sorted((s for s in (sources or SOURCES) if s.enabled), key=lambda s: (s.priority, s.slug))
