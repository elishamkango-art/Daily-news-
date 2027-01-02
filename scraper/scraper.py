"""Daily News Malawi - news collector.

Run from the repository root:

    python -m scraper.scraper

What it does, in order:
  1. Validates configuration (environment variables).
  2. Reads every enabled RSS feed in sources.py (politely: timeouts, retries, robots.txt).
  3. Cleans each item: headline, short snippet, date, link, optional thumbnail URL.
  4. Assigns a category + region.
  5. Removes duplicates (same link, or same headline already stored).
  6. Saves new articles to Supabase.
  7. Asks the `send-push` Edge Function to notify subscribers.

One broken source never stops the others.
Exit code: 0 = at least one source worked, 1 = everything failed / database down, 2 = bad config.
"""

from __future__ import annotations

import hashlib
import os
import re
import sys
import time
import warnings
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from typing import Any, Callable
from urllib import robotparser
from urllib.parse import parse_qsl, urlencode, urlparse, urlunparse

import feedparser
import requests
from bs4 import BeautifulSoup, MarkupResemblesLocatorWarning

from .categorizer import categorize
from .config import ConfigError, Settings, load_settings
from .database import Database, DatabaseError
from .logger import get_logger, gha_annotation, setup_logging
from .notifier import trigger_push
from .sources import SOURCES, Source, enabled_sources, validate_sources

log = get_logger("scraper")

warnings.filterwarnings("ignore", category=MarkupResemblesLocatorWarning)

RETRYABLE_STATUS = {429, 500, 502, 503, 504}
MAX_FEED_BYTES = 5 * 1024 * 1024
MAX_TITLE_CHARS = 300
ROBOTS_TOKEN = "DailyNewsMalawiBot"
TRACKING_PARAMS = {"fbclid", "gclid", "mc_cid", "mc_eid", "ocid", "igshid", "at_medium", "at_campaign", "at_custom1"}

_BOILERPLATE_RE = re.compile(
    r"(\s*The post .{1,300}? appeared first on .{1,200}?\.?\s*$)|(\s*\[\s*(?:…|\.\.\.|&#8230;)\s*\])",
    re.IGNORECASE | re.DOTALL,
)
_WHITESPACE_RE = re.compile(r"\s+")
_SPACE_BEFORE_PUNCT_RE = re.compile(r"\s+([.,;:!?)])")
_NON_ALNUM_RE = re.compile(r"[^a-z0-9]+")


class FetchError(RuntimeError):
    """A feed could not be downloaded."""


class FeedParseError(RuntimeError):
    """A download succeeded but it was not a usable feed."""


# --------------------------------------------------------------------------- data
@dataclass
class Article:
    url: str
    url_hash: str
    title: str
    title_fingerprint: str
    description: str | None
    image_url: str | None
    published_at: datetime
    source_slug: str
    category_slug: str
    region: str

    def to_row(self, source_id: int, category_id: int) -> dict[str, Any]:
        return {
            "url": self.url,
            "url_hash": self.url_hash,
            "title": self.title,
            "title_fingerprint": self.title_fingerprint,
            "description": self.description,
            "image_url": self.image_url,
            "published_at": self.published_at.isoformat(),
            "source_id": source_id,
            "category_id": category_id,
            "region": self.region,
        }


@dataclass
class SourceResult:
    slug: str
    ok: bool = False
    parsed: int = 0
    inserted: int = 0
    duplicates: int = 0
    skipped: dict[str, int] = field(default_factory=dict)
    error: str | None = None


@dataclass
class RunSummary:
    started_at: datetime
    results: list[SourceResult] = field(default_factory=list)
    new_article_ids: list[str] = field(default_factory=list)

    @property
    def total_inserted(self) -> int:
        return sum(r.inserted for r in self.results)

    @property
    def failed_sources(self) -> list[SourceResult]:
        return [r for r in self.results if not r.ok]

    def exit_code(self) -> int:
        if not self.results:
            return 1
        return 0 if any(r.ok for r in self.results) else 1


# ------------------------------------------------------------------ text helpers
def normalize_url(raw: Any) -> str | None:
    """Return a clean absolute http(s) URL, or None if it is not acceptable."""
    if not raw or not isinstance(raw, str):
        return None
    raw = raw.strip()
    if not raw or len(raw) > 2000 or any(c.isspace() for c in raw):
        return None
    try:
        parsed = urlparse(raw)
        host = parsed.hostname
        port = parsed.port
    except ValueError:
        return None
    if parsed.scheme not in ("http", "https") or not host or "." not in host:
        return None
    query = [
        (k, v)
        for k, v in parse_qsl(parsed.query, keep_blank_values=True)
        if not (k.lower().startswith("utm_") or k.lower() in TRACKING_PARAMS)
    ]
    netloc = host + (f":{port}" if port else "")
    return urlunparse((parsed.scheme, netloc, parsed.path or "/", "", urlencode(query), ""))


def url_hash(url: str) -> str:
    """Stable identity for a link: ignores http/https, trailing slash and host case."""
    parsed = urlparse(url)
    key = f"{(parsed.hostname or '').lower()}{parsed.path.rstrip('/')}"
    if parsed.query:
        key += f"?{parsed.query}"
    return hashlib.sha256(key.encode("utf-8")).hexdigest()


def title_fingerprint(title: str) -> str:
    """Identity of a headline, so the same story from two feeds is stored once."""
    normalized = _NON_ALNUM_RE.sub(" ", title.lower()).strip()
    return hashlib.sha256(normalized.encode("utf-8")).hexdigest()[:32]


def clean_text(value: Any) -> str:
    if not value or not isinstance(value, str):
        return ""
    text = BeautifulSoup(value, "html.parser").get_text(" ")
    text = _WHITESPACE_RE.sub(" ", text).strip()
    # get_text(" ") leaves a gap before punctuation that followed a tag: "today ." -> "today."
    return _SPACE_BEFORE_PUNCT_RE.sub(r"\1", text)


def truncate(text: str, limit: int) -> str:
    if len(text) <= limit:
        return text
    cut = text[:limit].rsplit(" ", 1)[0].rstrip(" ,;:-.")
    return (cut or text[:limit]) + "…"


# Malawi24 feeds start every summary with a promo sentence (sometimes with stray markup).
_SOURCE_PROMO_RE = re.compile(r"^This article was originally published on .{0,200}?news platform\.\s*", re.I)


def make_description(raw: Any, title: str, limit: int) -> str | None:
    text = _SOURCE_PROMO_RE.sub("", clean_text(raw))
    text = _BOILERPLATE_RE.sub("", text).strip()
    if not text or text.lower() == title.lower():
        return None
    return truncate(text, limit)


def extract_image(entry: Any) -> str | None:
    candidates: list[Any] = []
    for key in ("media_thumbnail", "media_content"):
        for item in entry.get(key) or []:
            if isinstance(item, dict):
                kind = (item.get("type") or item.get("medium") or "image").lower()
                if "image" in kind or kind == "image":
                    candidates.append(item.get("url"))
    for item in entry.get("enclosures") or []:
        if isinstance(item, dict) and str(item.get("type", "")).startswith("image/"):
            candidates.append(item.get("href") or item.get("url"))
    for candidate in candidates:
        url = normalize_url(candidate)
        if url:
            return url
    return None


def entry_datetime(entry: Any, now: datetime) -> datetime:
    for key in ("published_parsed", "updated_parsed"):
        parsed = entry.get(key)
        if parsed:
            try:
                value = datetime(*parsed[:6], tzinfo=timezone.utc)
            except (TypeError, ValueError):
                continue
            # A feed that claims the future gets clamped to "now".
            return min(value, now)
    return now


# ----------------------------------------------------------------------- parsing
def parse_entry(entry: Any, source: Source, settings: Settings, now: datetime) -> tuple[Article | None, str | None]:
    """Convert one feed item. Returns (article, None) or (None, reason_skipped)."""
    title = truncate(clean_text(entry.get("title")), MAX_TITLE_CHARS)
    if not title:
        return None, "missing_title"

    url = normalize_url(entry.get("link"))
    if not url:
        return None, "invalid_url"

    published_at = entry_datetime(entry, now)
    if published_at < now - timedelta(days=settings.max_article_age_days):
        return None, "too_old"

    raw_description = entry.get("summary") or entry.get("description")
    description = make_description(raw_description, title, settings.description_max_chars)

    category_slug, region = categorize(title, description or "", source)
    return (
        Article(
            url=url,
            url_hash=url_hash(url),
            title=title,
            title_fingerprint=title_fingerprint(title),
            description=description,
            image_url=extract_image(entry),
            published_at=published_at,
            source_slug=source.slug,
            category_slug=category_slug,
            region=region,
        ),
        None,
    )


def parse_feed(content: bytes | str, source: Source, settings: Settings, now: datetime) -> tuple[list[Article], dict[str, int]]:
    """Parse feed XML into articles. Raises FeedParseError if it is not a feed at all."""
    parsed = feedparser.parse(content)
    entries = list(parsed.entries or [])
    if not entries and (parsed.get("bozo") or not parsed.get("version")):
        raise FeedParseError(f"not a valid feed ({parsed.get('bozo_exception') or 'no RSS/Atom data found'})")
    if parsed.get("bozo"):
        log.warning("%s: feed has minor XML problems (%s) but items were readable.", source.slug, parsed.get("bozo_exception"))

    articles: list[Article] = []
    skipped: dict[str, int] = {}
    seen_hashes: set[str] = set()
    for entry in entries[: settings.max_articles_per_source]:
        article, reason = parse_entry(entry, source, settings, now)
        if article is None:
            skipped[reason or "unknown"] = skipped.get(reason or "unknown", 0) + 1
            continue
        if article.url_hash in seen_hashes:
            skipped["duplicate_in_feed"] = skipped.get("duplicate_in_feed", 0) + 1
            continue
        seen_hashes.add(article.url_hash)
        articles.append(article)
    return articles, skipped


# ---------------------------------------------------------------------- fetching
class RobotsChecker:
    """Checks robots.txt once per site.

    A missing file (4xx) or a connection failure allows the fetch. A server error or
    rate limit (5xx / 429) means "do not crawl for now" (RFC 9309).
    """

    def __init__(self, session: Any, settings: Settings):
        self.session = session
        self.settings = settings
        self._cache: dict[str, robotparser.RobotFileParser | None] = {}

    def allowed(self, url: str) -> bool:
        if not self.settings.respect_robots:
            return True
        parsed = urlparse(url)
        base = f"{parsed.scheme}://{parsed.netloc}"
        if base not in self._cache:
            self._cache[base] = self._load(base)
        parser = self._cache[base]
        return True if parser is None else parser.can_fetch(ROBOTS_TOKEN, url)

    def _load(self, base: str) -> robotparser.RobotFileParser | None:
        try:
            response = self.session.get(
                f"{base}/robots.txt", timeout=self.settings.request_timeout, headers={"User-Agent": self.settings.user_agent}
            )
        except requests.RequestException as exc:
            log.warning("Could not read %s/robots.txt (%s); continuing.", base, exc)
            return None
        parser = robotparser.RobotFileParser()
        if response.status_code == 429 or response.status_code >= 500:
            parser.parse(["User-agent: *", "Disallow: /"])
            return parser
        if response.status_code != 200:
            return None  # no robots.txt: nothing forbids us
        parser.parse(response.text.splitlines())
        return parser


def fetch_feed(
    session: Any,
    source: Source,
    settings: Settings,
    sleep: Callable[[float], None] = time.sleep,
) -> bytes:
    """Download a feed with a timeout and a few retries (exponential backoff)."""
    last_error = "unknown error"
    for attempt in range(1, settings.max_retries + 1):
        try:
            response = session.get(
                source.feed_url,
                timeout=settings.request_timeout,
                headers={
                    "User-Agent": settings.user_agent,
                    "Accept": "application/rss+xml, application/atom+xml, application/xml;q=0.9, text/xml;q=0.8, */*;q=0.5",
                },
            )
        except (requests.Timeout, requests.ConnectionError) as exc:
            last_error = f"{type(exc).__name__}: {exc}"
        except requests.RequestException as exc:
            raise FetchError(f"request failed: {exc}") from exc
        else:
            status = response.status_code
            if status == 200:
                content = response.content
                if len(content) > MAX_FEED_BYTES:
                    raise FetchError("feed is larger than 5 MB; refusing to parse it")
                return content
            if status not in RETRYABLE_STATUS:
                raise FetchError(f"HTTP {status}")
            last_error = f"HTTP {status}"

        if attempt < settings.max_retries:
            delay = settings.retry_backoff ** attempt
            log.warning("%s: attempt %d/%d failed (%s); retrying in %.1fs", source.slug, attempt, settings.max_retries, last_error, delay)
            sleep(delay)
    raise FetchError(f"gave up after {settings.max_retries} attempts ({last_error})")


# --------------------------------------------------------------------------- run
def run(
    settings: Settings,
    db: Database,
    session: Any,
    sources: list[Source] | None = None,
    now: datetime | None = None,
    sleep: Callable[[float], None] = time.sleep,
) -> RunSummary:
    """Collect every enabled source. Raises DatabaseError only if the database is unusable at the start."""
    active = enabled_sources(sources if sources is not None else SOURCES)
    now = now or datetime.now(timezone.utc)
    summary = RunSummary(started_at=now)

    category_ids = db.get_category_ids()
    source_ids = db.upsert_sources(active)
    known = db.recent_fingerprints(days=settings.max_article_age_days + 7)
    robots = RobotsChecker(session, settings)

    for source in active:
        result = SourceResult(slug=source.slug)
        try:
            if not robots.allowed(source.feed_url):
                raise FetchError("blocked by robots.txt")
            content = fetch_feed(session, source, settings, sleep=sleep)
            articles, skipped = parse_feed(content, source, settings, now)
            result.parsed = len(articles)
            result.skipped = skipped

            fresh: list[Article] = []
            batch: set[str] = set()
            for article in articles:
                if article.title_fingerprint in known or article.title_fingerprint in batch:
                    result.duplicates += 1
                    continue
                batch.add(article.title_fingerprint)
                fresh.append(article)

            if fresh:
                rows = [a.to_row(source_ids[source.slug], category_ids[a.category_slug]) for a in fresh]
                inserted = db.insert_articles(rows)
                result.inserted = len(inserted)
                result.duplicates += len(rows) - len(inserted)
                summary.new_article_ids.extend(str(row["id"]) for row in inserted if row.get("id"))
                # only after a successful save, so a failed source cannot hide another's copy
                known.update(batch)
            result.ok = True
            db.update_source_status(source_ids[source.slug], True, None)
            log.info(
                "%s: %d parsed, %d new, %d duplicates, skipped=%s",
                source.slug, result.parsed, result.inserted, result.duplicates, result.skipped or "{}",
            )
        except Exception as exc:  # one bad source must never stop the run
            result.ok = False
            result.error = f"{type(exc).__name__}: {exc}"
            log.error("%s: FAILED - %s", source.slug, result.error)
            gha_annotation("warning", f"Source failed: {source.name}", result.error)
            try:
                if source.slug in source_ids:
                    db.update_source_status(source_ids[source.slug], False, result.error)
            except DatabaseError as db_exc:
                log.warning("Could not record failure for %s: %s", source.slug, db_exc)
        summary.results.append(result)

    try:
        db.purge_old_articles(settings.retention_days)
    except DatabaseError as exc:
        log.warning("Cleanup skipped: %s", exc)

    return summary


def write_step_summary(summary: RunSummary) -> None:
    """Append a Markdown table to the GitHub Actions run page (no-op elsewhere)."""
    path = os.environ.get("GITHUB_STEP_SUMMARY")
    if not path:
        return
    lines = [
        "## Daily News Malawi - collection summary",
        "",
        f"**New articles saved:** {summary.total_inserted}",
        "",
        "| Source | Status | New | Duplicates | Note |",
        "|---|---|---|---|---|",
    ]
    for r in summary.results:
        status = "OK" if r.ok else "FAILED"
        lines.append(f"| {r.slug} | {status} | {r.inserted} | {r.duplicates} | {(r.error or '').replace('|', '/')} |")
    with open(path, "a", encoding="utf-8") as handle:
        handle.write("\n".join(lines) + "\n")


def main() -> int:
    setup_logging()
    try:
        settings = load_settings()
        validate_sources(SOURCES)
    except (ConfigError, ValueError) as exc:
        log.critical("%s", exc)
        gha_annotation("error", "Configuration problem", str(exc))
        return 2

    session = requests.Session()
    session.headers.update({"User-Agent": settings.user_agent})

    try:
        db = Database.from_settings(settings)
        summary = run(settings, db, session)
    except DatabaseError as exc:
        log.critical("Database problem: %s", exc)
        gha_annotation("error", "Database problem", str(exc))
        return 1

    write_step_summary(summary)
    log.info(
        "Done: %d new articles; %d/%d sources OK.",
        summary.total_inserted, len(summary.results) - len(summary.failed_sources), len(summary.results),
    )

    if summary.new_article_ids:
        trigger_push(settings, session, summary.new_article_ids)

    code = summary.exit_code()
    if code != 0:
        gha_annotation("error", "All sources failed", "No source could be collected. See the log above.")
    return code


if __name__ == "__main__":
    sys.exit(main())
