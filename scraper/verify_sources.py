"""Check every configured feed WITHOUT touching the database.

    python -m scraper.verify_sources

Prints OK / FAIL for each source so you can fix or remove broken ones in sources.py.
Needs internet access but no Supabase credentials.
"""

from __future__ import annotations

import sys
from datetime import datetime, timezone

import requests

from .config import DEFAULT_USER_AGENT, Settings
from .logger import setup_logging
from .scraper import FeedParseError, FetchError, RobotsChecker, fetch_feed, parse_feed
from .sources import SOURCES, enabled_sources, validate_sources


def main() -> int:
    setup_logging("WARNING")
    validate_sources(SOURCES)
    settings = Settings(supabase_url="https://unused.invalid", supabase_service_role_key="unused", max_retries=2)
    session = requests.Session()
    session.headers.update({"User-Agent": DEFAULT_USER_AGENT})
    robots = RobotsChecker(session, settings)
    now = datetime.now(timezone.utc)

    failures = 0
    for source in enabled_sources():
        try:
            if not robots.allowed(source.feed_url):
                raise FetchError("blocked by robots.txt")
            content = fetch_feed(session, source, settings)
            articles, skipped = parse_feed(content, source, settings, now)
            print(f"OK    {source.slug:<18} {len(articles):>3} usable items  (skipped: {skipped or 'none'})")
        except (FetchError, FeedParseError) as exc:
            failures += 1
            print(f"FAIL  {source.slug:<18} {exc}   [{source.feed_url}]")
    print(f"\n{failures} source(s) failed." if failures else "\nAll sources responded.")
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
