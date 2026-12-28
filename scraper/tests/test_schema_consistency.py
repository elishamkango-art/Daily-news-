"""The scraper, the SQL schema, the Edge Functions and the frontend must agree on column names."""

import re
from pathlib import Path

from scraper.scraper import Article
from scraper.sources import SOURCES
from datetime import datetime, timezone

ROOT = Path(__file__).resolve().parents[2]
SQL = "\n".join(p.read_text() for p in sorted((ROOT / "supabase" / "migrations").glob("*.sql")))


def table_columns(table: str) -> set[str]:
    match = re.search(rf"create table if not exists public\.{table} \((.*?)\n\);", SQL, re.S)
    assert match, f"table {table} not found in migrations"
    cols = set()
    for line in match.group(1).splitlines():
        line = line.strip()
        m = re.match(r"([a-z_0-9]+)\s+(?:text|uuid|integer|smallint|boolean|timestamptz)", line)
        if m:
            cols.add(m.group(1))
    return cols


def test_article_row_matches_articles_table():
    article = Article(
        url="https://a.example/x", url_hash="h", title="t", title_fingerprint="f", description=None,
        image_url=None, published_at=datetime.now(timezone.utc), source_slug="s", category_slug="malawi", region="malawi",
    )
    row_keys = set(article.to_row(1, 1))
    columns = table_columns("articles")
    assert row_keys <= columns, f"scraper writes unknown columns: {row_keys - columns}"
    # columns the database fills itself
    assert columns - row_keys <= {"id", "fetched_at"}


def test_sources_upsert_matches_sources_table():
    source_code = (ROOT / "scraper" / "database.py").read_text()
    block = re.search(r'payload = \[\s*\{(.*?)\}\s*for s in sources', source_code, re.S).group(1)
    keys = set(re.findall(r'"([a-z_]+)":', block))
    assert keys <= table_columns("sources")


def test_source_status_columns_exist():
    source_code = (ROOT / "scraper" / "database.py").read_text()
    for column in ("last_fetched_at", "last_status", "last_error"):
        assert column in source_code and column in table_columns("sources")


def test_every_source_region_and_category_is_valid_in_sql():
    from scraper.categorizer import GEO_CATEGORY, TOPIC_TERMS

    seeded = set(re.findall(r"\('([a-z]+)',\s+'[^']+',\s+\d\)", SQL))
    used = set(GEO_CATEGORY.values()) | set(TOPIC_TERMS)
    assert used <= seeded, f"categories not seeded in SQL: {used - seeded}"
    for s in SOURCES:
        assert s.region in ("malawi", "africa", "world")


def test_frontend_and_edge_functions_use_existing_columns():
    api = (ROOT / "src" / "lib" / "articlesApi.ts").read_text()
    base = re.search(r'BASE_COLUMNS = "([^"]+)"', api).group(1)
    article_cols = table_columns("articles")
    for col in re.split(r",(?![^()]*\))", base):
        embedded = re.match(r"(?:[a-z_]+:)?([a-z_]+)(?:!inner)?\(([^)]*)\)", col)
        if embedded:  # PostgREST embed, e.g. source:sources(name,slug)
            relation, inner = embedded.groups()
            for inner_col in inner.split(","):
                assert inner_col in table_columns(relation), f"{relation}.{inner_col} does not exist"
        else:
            assert col in article_cols, f"frontend selects unknown column {col}"
    # the category embed used when filtering
    for inner_col in re.search(r"categories!inner\(([^)]*)\)", api).group(1).split(","):
        assert inner_col in table_columns("categories")

    # columns the browser may read from `sources` must be granted to the public role in the RLS migration
    granted = re.search(r"grant select \(([^)]*)\) on public\.sources", SQL).group(1)
    granted_cols = {c.strip() for c in granted.split(",")}
    assert {"name", "slug"} <= granted_cols

    send = (ROOT / "supabase" / "functions" / "send-push" / "index.ts").read_text()
    articles_select = re.search(r'from\("articles"\)\s*\.select\("([^"]+)"\)', send).group(1)
    for col in re.split(r",(?![^()]*\))", articles_select):
        embedded = re.match(r"(?:[a-z_]+:)?([a-z_]+)\(([^)]*)\)", col.strip())
        if embedded:
            relation, inner = embedded.groups()
            for inner_col in inner.split(","):
                assert inner_col.strip() in table_columns(relation), f"{relation}.{inner_col}"
        else:
            assert col.strip() in article_cols, col
    subs_select = re.search(r'from\("push_subscriptions"\)\s*\.select\("([^"]+)"\)', send).group(1)
    for col in [c.strip() for c in subs_select.split(",")]:
        assert col in table_columns("push_subscriptions"), col
    log_select = re.search(r'from\("notification_log"\)\s*\.select\("([^"]+)"\)', send).group(1)
    for col in [c.strip() for c in log_select.split(",")]:
        assert col in table_columns("notification_log"), col

    subscribe = (ROOT / "supabase" / "functions" / "push-subscribe" / "index.ts").read_text()
    upsert_block = re.search(r"upsert\(\s*\{(.*?)\},\s*\{ onConflict", subscribe, re.S).group(1)
    for col in re.findall(r"^\s*([a-z_0-9]+):", upsert_block, re.M):
        assert col in table_columns("push_subscriptions"), col


def test_workflow_secret_names_match_config():
    workflow = (ROOT / ".github" / "workflows" / "daily-news.yml").read_text()
    config = (ROOT / "scraper" / "config.py").read_text()
    for name in re.findall(r"secrets\.([A-Z_]+)", workflow):
        assert name in config, f"{name} is passed by the workflow but never read by config.py"
    assert 'cron: "0 4 * * *"' in workflow  # 04:00 UTC = 06:00 Malawi
    assert "workflow_dispatch" in workflow
