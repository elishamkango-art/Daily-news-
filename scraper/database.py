"""Supabase access for the scraper.

The scraper uses the SERVICE ROLE key, which bypasses Row Level Security.
That key lives only in GitHub Actions secrets / your local .env. It is never
sent to the frontend.
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any, Iterable

from .config import Settings
from .logger import get_logger
from .sources import Source

log = get_logger("database")

INSERT_CHUNK_SIZE = 100
READ_PAGE_SIZE = 1000  # Supabase returns at most this many rows per request by default


class DatabaseError(RuntimeError):
    """Any failure talking to Supabase (network, auth, bad schema...)."""


class Database:
    """Thin wrapper around a supabase-py client.

    The client is injected so tests can pass a fake one.
    """

    def __init__(self, client: Any):
        self.client = client

    @classmethod
    def from_settings(cls, settings: Settings) -> "Database":
        try:
            from supabase import create_client  # imported lazily: tests do not need it
        except ImportError as exc:  # pragma: no cover - depends on environment
            raise DatabaseError("The 'supabase' package is not installed. Run: pip install -r scraper/requirements.txt") from exc
        try:
            client = create_client(settings.supabase_url, settings.supabase_service_role_key)
        except Exception as exc:
            raise DatabaseError(f"Could not create Supabase client: {exc}") from exc
        return cls(client)

    # ------------------------------------------------------------------ reads
    def get_category_ids(self) -> dict[str, int]:
        try:
            rows = self.client.table("categories").select("id,slug").execute().data
        except Exception as exc:
            raise DatabaseError(f"Could not load categories: {exc}") from exc
        mapping = {row["slug"]: row["id"] for row in rows or []}
        if not mapping:
            raise DatabaseError(
                "The categories table is empty. Did you run the SQL migrations in supabase/migrations?"
            )
        return mapping

    def recent_fingerprints(self, days: int) -> set[str]:
        """Title fingerprints of recently stored articles (cross-source duplicate check)."""
        since = (datetime.now(timezone.utc) - timedelta(days=days)).isoformat()
        found: set[str] = set()
        start = 0
        while True:
            try:
                rows = (
                    self.client.table("articles")
                    .select("title_fingerprint")
                    .gte("fetched_at", since)
                    .order("id")
                    .range(start, start + READ_PAGE_SIZE - 1)
                    .execute()
                    .data
                ) or []
            except Exception as exc:
                raise DatabaseError(f"Could not load recent articles: {exc}") from exc
            found.update(row["title_fingerprint"] for row in rows)
            if len(rows) < READ_PAGE_SIZE:
                return found
            start += READ_PAGE_SIZE

    # ----------------------------------------------------------------- writes
    def upsert_sources(self, sources: Iterable[Source]) -> dict[str, int]:
        payload = [
            {
                "slug": s.slug,
                "name": s.name,
                "website_url": s.website_url,
                "feed_url": s.feed_url,
                "region": s.region,
                "priority": s.priority,
                "is_active": s.enabled,
            }
            for s in sources
        ]
        try:
            rows = self.client.table("sources").upsert(payload, on_conflict="slug").execute().data
        except Exception as exc:
            raise DatabaseError(f"Could not save sources: {exc}") from exc
        return {row["slug"]: row["id"] for row in rows or []}

    def insert_articles(self, rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
        """Insert new articles. Rows whose url_hash already exists are silently skipped.

        Returns only the rows that were really inserted (with their new ids).
        """
        inserted: list[dict[str, Any]] = []
        for start in range(0, len(rows), INSERT_CHUNK_SIZE):
            chunk = rows[start : start + INSERT_CHUNK_SIZE]
            try:
                result = (
                    self.client.table("articles")
                    .upsert(chunk, on_conflict="url_hash", ignore_duplicates=True)
                    .execute()
                )
            except Exception as exc:
                raise DatabaseError(f"Could not insert articles: {exc}") from exc
            inserted.extend(result.data or [])
        return inserted

    def update_source_status(self, source_id: int, ok: bool, error: str | None) -> None:
        payload: dict[str, Any] = {
            "last_fetched_at": datetime.now(timezone.utc).isoformat(),
            "last_status": "ok" if ok else "error",
            "last_error": None if ok else (error or "unknown error")[:500],
        }
        try:
            self.client.table("sources").update(payload).eq("id", source_id).execute()
        except Exception as exc:
            raise DatabaseError(f"Could not update source status: {exc}") from exc

    def purge_old_articles(self, days: int) -> None:
        """Keep the free-tier database small by deleting old articles."""
        cutoff = (datetime.now(timezone.utc) - timedelta(days=days)).isoformat()
        try:
            self.client.table("articles").delete().lt("published_at", cutoff).execute()
        except Exception as exc:
            raise DatabaseError(f"Could not purge old articles: {exc}") from exc
