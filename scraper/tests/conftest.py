"""Shared fakes and sample feeds for the scraper tests (no network, no Supabase needed)."""

from __future__ import annotations

from datetime import datetime, timezone
from types import SimpleNamespace

import pytest
import requests

from scraper.config import Settings
from scraper.sources import Source

NOW = datetime(2026, 11, 15, 4, 0, tzinfo=timezone.utc)


@pytest.fixture
def now():
    return NOW


@pytest.fixture
def settings():
    return Settings(
        supabase_url="https://abcd1234.supabase.co",
        supabase_service_role_key="test-service-role",
        push_trigger_secret="test-secret",
        max_retries=3,
        retry_backoff=1.0,
    )


@pytest.fixture
def malawi_source():
    return Source(
        slug="test-malawi", name="Test Malawi", feed_url="https://news.example.mw/feed/",
        website_url="https://news.example.mw", region="malawi", priority=1,
    )


@pytest.fixture
def world_source():
    return Source(
        slug="test-world", name="Test World", feed_url="https://world.example.org/rss.xml",
        website_url="https://world.example.org", region="world", priority=20,
    )


def rss(items: str, title: str = "Test feed") -> str:
    return f"""<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:media="http://search.yahoo.com/mrss/" xmlns:content="http://purl.org/rss/1.0/modules/content/">
<channel><title>{title}</title><link>https://example.org</link><description>t</description>
{items}
</channel></rss>"""


def item(title="Headline", link="https://news.example.mw/a1", desc="A short summary.", pub="Sun, 15 Nov 2026 02:00:00 +0000", extra=""):
    parts = []
    if title is not None:
        parts.append(f"<title>{title}</title>")
    if link is not None:
        parts.append(f"<link>{link}</link>")
    if desc is not None:
        parts.append(f"<description><![CDATA[{desc}]]></description>")
    if pub is not None:
        parts.append(f"<pubDate>{pub}</pubDate>")
    parts.append(extra)
    return "<item>" + "".join(parts) + "</item>"


class FakeResponse:
    def __init__(self, status_code=200, content=b"", text=None, json_data=None):
        self.status_code = status_code
        self.content = content if isinstance(content, bytes) else content.encode("utf-8")
        self.text = text if text is not None else self.content.decode("utf-8", "replace")
        self._json = json_data

    def json(self):
        if self._json is None:
            raise ValueError("no json")
        return self._json


class FakeSession:
    """Maps URL -> a response, an exception, or a list of those (consumed in order)."""

    def __init__(self, routes=None):
        self.routes = routes or {}
        self.calls: list[str] = []
        self.posts: list[dict] = []
        self.post_result = FakeResponse(200, b"{}", json_data={"sent": 1})

    def get(self, url, **kwargs):
        self.calls.append(url)
        outcome = self.routes.get(url, FakeResponse(404))
        if isinstance(outcome, list):
            outcome = outcome.pop(0) if len(outcome) > 1 else outcome[0]
        if isinstance(outcome, Exception):
            raise outcome
        return outcome

    def post(self, url, **kwargs):
        self.posts.append({"url": url, **kwargs})
        if isinstance(self.post_result, Exception):
            raise self.post_result
        return self.post_result


class FakeQuery:
    def __init__(self, db, table):
        self.db, self.table, self.op, self.payload, self.kwargs = db, table, "select", None, {}

    def select(self, *_a, **_k):
        self.op = "select"
        return self

    def upsert(self, payload, **kwargs):
        self.op, self.payload, self.kwargs = "upsert", payload, kwargs
        return self

    def update(self, payload):
        self.op, self.payload = "update", payload
        return self

    def delete(self):
        self.op = "delete"
        return self

    def __getattr__(self, name):  # gte/lt/eq/limit/... are chainable no-ops
        if name in {"gte", "lt", "eq", "limit", "order", "range"}:
            return lambda *a, **k: self
        raise AttributeError(name)

    def execute(self):
        if self.db.fail_on == self.table or self.db.fail_on == "*":
            raise ConnectionError("connection refused")
        return SimpleNamespace(data=self.db.handle(self))


class FakeSupabase:
    """Enough of the supabase-py client for the scraper: in-memory tables."""

    def __init__(self, fail_on: str | None = None):
        self.fail_on = fail_on
        self.categories = [
            {"id": i + 1, "slug": s}
            for i, s in enumerate(["malawi", "africa", "international", "tech", "education", "business", "sports", "science"])
        ]
        self.sources: dict[str, dict] = {}
        self.articles: dict[str, dict] = {}
        self.source_updates: list[dict] = []
        self._next_id = 1

    def table(self, name):
        return FakeQuery(self, name)

    def handle(self, q: FakeQuery):
        if q.table == "categories":
            return self.categories
        if q.table == "sources":
            if q.op == "upsert":
                out = []
                for row in q.payload:
                    existing = self.sources.setdefault(row["slug"], {"id": len(self.sources) + 1})
                    existing.update(row)
                    out.append({"id": existing["id"], "slug": row["slug"]})
                return out
            if q.op == "update":
                self.source_updates.append(q.payload)
                return []
        if q.table == "articles":
            if q.op == "select":
                return [{"title_fingerprint": a["title_fingerprint"]} for a in self.articles.values()]
            if q.op == "upsert":
                inserted = []
                for row in q.payload:
                    if row["url_hash"] in self.articles:
                        continue  # ignore_duplicates
                    stored = dict(row, id=f"id-{self._next_id}")
                    self._next_id += 1
                    self.articles[row["url_hash"]] = stored
                    inserted.append(stored)
                return inserted
            if q.op == "delete":
                return []
        return []
