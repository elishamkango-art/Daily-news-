from datetime import timedelta

import pytest

from scraper.scraper import (
    FeedParseError,
    clean_text,
    normalize_url,
    parse_feed,
    title_fingerprint,
    truncate,
    url_hash,
)
from .conftest import item, rss


def parse(xml, source, settings, now):
    return parse_feed(xml, source, settings, now)


def test_headline_description_date_link_source(malawi_source, settings, now):
    xml = rss(item(title="Mzuzu market reopens", link="https://news.example.mw/mzuzu", desc="<p>Traders returned <b>today</b>.</p>"))
    articles, skipped = parse(xml, malawi_source, settings, now)
    assert skipped == {}
    a = articles[0]
    assert a.title == "Mzuzu market reopens"
    assert a.description == "Traders returned today."  # HTML stripped
    assert a.url == "https://news.example.mw/mzuzu"
    assert a.published_at.isoformat() == "2026-11-15T02:00:00+00:00"
    assert a.source_slug == "test-malawi"
    assert a.region == "malawi"


def test_missing_description_is_allowed(malawi_source, settings, now):
    articles, _ = parse(rss(item(desc=None)), malawi_source, settings, now)
    assert len(articles) == 1 and articles[0].description is None


def test_description_equal_to_title_is_dropped(malawi_source, settings, now):
    articles, _ = parse(rss(item(title="Same text", desc="Same text")), malawi_source, settings, now)
    assert articles[0].description is None


def test_missing_title_skipped(malawi_source, settings, now):
    articles, skipped = parse(rss(item(title=None) + item(title="Good", link="https://news.example.mw/g")), malawi_source, settings, now)
    assert len(articles) == 1
    assert skipped == {"missing_title": 1}


@pytest.mark.parametrize(
    "bad_link",
    ["not a url", "ftp://news.example.mw/a", "javascript:alert(1)", "https://localhost/a", "//news.example.mw/a", None],
)
def test_invalid_urls_are_skipped(bad_link, malawi_source, settings, now):
    articles, skipped = parse(rss(item(link=bad_link)), malawi_source, settings, now)
    assert articles == []
    assert skipped == {"invalid_url": 1}


def test_old_articles_skipped(malawi_source, settings, now):
    old = (now - timedelta(days=30)).strftime("%a, %d %b %Y %H:%M:%S +0000")
    articles, skipped = parse(rss(item(pub=old)), malawi_source, settings, now)
    assert articles == [] and skipped == {"too_old": 1}


def test_missing_and_future_dates_become_now(malawi_source, settings, now):
    a1, _ = parse(rss(item(pub=None, link="https://news.example.mw/1")), malawi_source, settings, now)
    assert a1[0].published_at == now
    a2, _ = parse(rss(item(pub="Mon, 01 Jan 2035 00:00:00 +0000", link="https://news.example.mw/2")), malawi_source, settings, now)
    assert a2[0].published_at == now


def test_tracking_params_removed_and_duplicates_in_feed_collapsed(malawi_source, settings, now):
    xml = rss(
        item(title="One", link="https://news.example.mw/a?utm_source=x&id=5#top")
        + item(title="One again", link="https://news.example.mw/a/?id=5")
    )
    articles, skipped = parse(xml, malawi_source, settings, now)
    assert len(articles) == 1
    assert articles[0].url == "https://news.example.mw/a?id=5"
    assert skipped == {"duplicate_in_feed": 1}


def test_wordpress_boilerplate_removed(malawi_source, settings, now):
    desc = "Police arrested two men. […] The post Two arrested appeared first on Malawi Test News."
    articles, _ = parse(rss(item(desc=desc)), malawi_source, settings, now)
    assert articles[0].description == "Police arrested two men."


def test_long_description_is_truncated_not_republished(malawi_source, settings, now):
    long_text = "word " * 400
    articles, _ = parse(rss(item(desc=long_text)), malawi_source, settings, now)
    assert len(articles[0].description) <= settings.description_max_chars + 1
    assert articles[0].description.endswith("…")


def test_thumbnail_extracted_only_when_valid(malawi_source, settings, now):
    good = '<media:thumbnail url="https://img.example.mw/p.jpg" width="100" height="60"/>'
    bad = '<media:thumbnail url="not-a-url"/>'
    a, _ = parse(rss(item(extra=good)), malawi_source, settings, now)
    b, _ = parse(rss(item(extra=bad)), malawi_source, settings, now)
    assert a[0].image_url == "https://img.example.mw/p.jpg"
    assert b[0].image_url is None


def test_not_a_feed_raises(malawi_source, settings, now):
    with pytest.raises(FeedParseError):
        parse("<html><body>Just a web page</body></html>", malawi_source, settings, now)


def test_max_articles_per_source(malawi_source, settings, now):
    from dataclasses import replace

    items = "".join(item(title=f"Story {i}", link=f"https://news.example.mw/s{i}") for i in range(10))
    articles, _ = parse(rss(items), malawi_source, replace(settings, max_articles_per_source=3), now)
    assert len(articles) == 3


def test_helpers():
    assert normalize_url(" https://Example.com:8080/x?a=1&utm_medium=z ") == "https://example.com:8080/x?a=1"
    assert normalize_url("https://user:pw@example.com/x") == "https://example.com/x"  # credentials dropped
    assert url_hash("http://a.com/x/") == url_hash("https://A.com/x")
    assert title_fingerprint("Malawi: Big News!") == title_fingerprint("malawi big   news")
    assert clean_text("<script>x</script>Hi &amp; bye") .endswith("Hi & bye")
    assert truncate("short", 10) == "short"
