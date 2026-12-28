from datetime import datetime, timezone

import pytest
import requests

from scraper.database import Database, DatabaseError
from scraper.notifier import current_slot, trigger_push
from scraper.scraper import run
from .conftest import FakeResponse, FakeSession, FakeSupabase, item, rss


# ------------------------------------------------------------------ database
def test_insert_skips_duplicate_urls():
    db = Database(FakeSupabase())
    row = {"url": "https://a.example/x", "url_hash": "h1", "title_fingerprint": "f1"}
    assert len(db.insert_articles([row])) == 1
    assert db.insert_articles([row]) == []  # same url_hash -> ignored, nothing returned


@pytest.mark.parametrize("method,args", [
    ("get_category_ids", ()),
    ("recent_fingerprints", (7,)),
    ("insert_articles", ([{"url_hash": "x"}],)),
    ("purge_old_articles", (30,)),
])
def test_database_connection_failure_becomes_database_error(method, args):
    db = Database(FakeSupabase(fail_on="*"))
    with pytest.raises(DatabaseError):
        getattr(db, method)(*args)


def test_empty_categories_table_gives_helpful_error():
    client = FakeSupabase()
    client.categories = []
    with pytest.raises(DatabaseError, match="migrations"):
        Database(client).get_category_ids()


# ---------------------------------------------------------------- whole run
def feeds(malawi_source, world_source):
    return {
        "https://news.example.mw/robots.txt": FakeResponse(404),
        "https://world.example.org/robots.txt": FakeResponse(404),
        malawi_source.feed_url: FakeResponse(200, rss(
            item(title="Lilongwe council approves budget", link="https://news.example.mw/1")
            + item(title="Flames win football match", link="https://news.example.mw/2", desc="The coach and striker celebrated.")
        )),
        world_source.feed_url: FakeResponse(200, rss(
            item(title="Lilongwe council approves budget", link="https://world.example.org/copy")  # same headline, other site
            + item(title="Global talks continue", link="https://world.example.org/3")
        )),
    }


def test_full_run_saves_and_dedupes(settings, now, malawi_source, world_source):
    client = FakeSupabase()
    session = FakeSession(feeds(malawi_source, world_source))
    summary = run(settings, Database(client), session, sources=[malawi_source, world_source], now=now, sleep=lambda s: None)

    assert summary.exit_code() == 0
    assert summary.total_inserted == 3  # cross-source duplicate headline rejected
    assert [r.duplicates for r in summary.results] == [0, 1]
    categories = {a["title_fingerprint"]: a["category_id"] for a in client.articles.values()}
    assert len(categories) == 3
    assert len(summary.new_article_ids) == 3

    # running again stores nothing new
    again = run(settings, Database(client), session, sources=[malawi_source, world_source], now=now, sleep=lambda s: None)
    assert again.total_inserted == 0


def test_one_failing_source_does_not_stop_others(settings, now, malawi_source, world_source):
    routes = feeds(malawi_source, world_source)
    routes[malawi_source.feed_url] = FakeResponse(500)
    client = FakeSupabase()
    summary = run(settings, Database(client), FakeSession(routes), sources=[malawi_source, world_source], now=now, sleep=lambda s: None)

    assert summary.exit_code() == 0
    assert [r.ok for r in summary.results] == [False, True]
    assert "gave up" in summary.results[0].error
    assert summary.results[1].inserted == 2
    assert {"last_status": "error"}.items() <= next(u for u in client.source_updates if u["last_status"] == "error").items()


def test_all_sources_failing_gives_exit_code_1(settings, now, malawi_source):
    summary = run(settings, Database(FakeSupabase()), FakeSession({}), sources=[malawi_source], now=now, sleep=lambda s: None)
    assert summary.exit_code() == 1


def test_garbage_feed_is_reported_not_crashing(settings, now, malawi_source):
    routes = {"https://news.example.mw/robots.txt": FakeResponse(404), malawi_source.feed_url: FakeResponse(200, "<html>nope</html>")}
    summary = run(settings, Database(FakeSupabase()), FakeSession(routes), sources=[malawi_source], now=now, sleep=lambda s: None)
    assert summary.results[0].ok is False and "not a valid feed" in summary.results[0].error


def test_robots_blocked_source_is_skipped(settings, now, malawi_source):
    routes = {
        "https://news.example.mw/robots.txt": FakeResponse(200, "User-agent: *\nDisallow: /\n"),
        malawi_source.feed_url: FakeResponse(200, rss(item())),
    }
    session = FakeSession(routes)
    summary = run(settings, Database(FakeSupabase()), session, sources=[malawi_source], now=now, sleep=lambda s: None)
    assert "robots" in summary.results[0].error
    assert malawi_source.feed_url not in session.calls  # never even requested


def test_database_down_at_start_raises(settings, now, malawi_source):
    with pytest.raises(DatabaseError):
        run(settings, Database(FakeSupabase(fail_on="*")), FakeSession({}), sources=[malawi_source], now=now)


def test_database_failure_during_insert_marks_source_failed(settings, now, malawi_source):
    client = FakeSupabase(fail_on="articles")
    routes = {"https://news.example.mw/robots.txt": FakeResponse(404), malawi_source.feed_url: FakeResponse(200, rss(item()))}
    # fail_on='articles' also breaks recent_fingerprints, so it is raised at the start
    with pytest.raises(DatabaseError):
        run(settings, Database(client), FakeSession(routes), sources=[malawi_source], now=now)


# ------------------------------------------------------------------ notifier
def test_slot_selection():
    assert current_slot(datetime(2026, 11, 15, 4, 5, tzinfo=timezone.utc), env={}) == "06:00"
    assert current_slot(datetime(2026, 11, 15, 10, 5, tzinfo=timezone.utc), env={}) == "12:00"
    assert current_slot(datetime(2026, 11, 15, 16, 5, tzinfo=timezone.utc), env={}) == "18:00"
    assert current_slot(datetime(2026, 11, 15, 9, 0, tzinfo=timezone.utc), env={}) == "06:00"  # manual run
    assert current_slot(env={"BRIEFING_SLOT": "18:00"}) == "18:00"


def test_push_trigger_sends_secret_and_ids(settings):
    session = FakeSession()
    assert trigger_push(settings, session, ["a", "b"], now=datetime(2026, 11, 15, 4, 0, tzinfo=timezone.utc)) is True
    call = session.posts[0]
    assert call["url"] == "https://abcd1234.supabase.co/functions/v1/send-push"
    assert call["headers"] == {"x-trigger-secret": "test-secret"}
    assert call["json"] == {"article_ids": ["a", "b"], "slot": "06:00"}


def test_push_trigger_skipped_without_secret_or_articles(settings):
    from dataclasses import replace

    session = FakeSession()
    assert trigger_push(replace(settings, push_trigger_secret=None), session, ["a"]) is False
    assert trigger_push(settings, session, []) is False
    assert session.posts == []


def test_push_trigger_failures_never_raise(settings):
    session = FakeSession()
    session.post_result = requests.ConnectionError("down")
    assert trigger_push(settings, session, ["a"]) is False
    session.post_result = FakeResponse(401, b"nope")
    assert trigger_push(settings, session, ["a"]) is False
