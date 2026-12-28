from dataclasses import replace

import pytest
import requests

from scraper.scraper import FetchError, RobotsChecker, fetch_feed
from .conftest import FakeResponse, FakeSession


def test_success_first_try(malawi_source, settings):
    session = FakeSession({malawi_source.feed_url: FakeResponse(200, b"<rss/>")})
    assert fetch_feed(session, malawi_source, settings, sleep=lambda s: None) == b"<rss/>"
    assert len(session.calls) == 1


def test_retries_timeouts_then_succeeds(malawi_source, settings):
    delays = []
    session = FakeSession({malawi_source.feed_url: [requests.Timeout("slow"), requests.ConnectionError("reset"), FakeResponse(200, b"ok")]})
    assert fetch_feed(session, malawi_source, replace(settings, retry_backoff=2.0), sleep=delays.append) == b"ok"
    assert len(session.calls) == 3
    assert delays == [2.0, 4.0]  # exponential backoff


def test_retries_5xx_and_gives_up(malawi_source, settings):
    session = FakeSession({malawi_source.feed_url: FakeResponse(503)})
    with pytest.raises(FetchError, match="gave up after 3 attempts"):
        fetch_feed(session, malawi_source, settings, sleep=lambda s: None)
    assert len(session.calls) == 3


def test_404_is_not_retried(malawi_source, settings):
    session = FakeSession({malawi_source.feed_url: FakeResponse(404)})
    with pytest.raises(FetchError, match="HTTP 404"):
        fetch_feed(session, malawi_source, settings, sleep=lambda s: None)
    assert len(session.calls) == 1


def test_huge_feed_refused(malawi_source, settings):
    session = FakeSession({malawi_source.feed_url: FakeResponse(200, b"x" * (5 * 1024 * 1024 + 1))})
    with pytest.raises(FetchError, match="5 MB"):
        fetch_feed(session, malawi_source, settings, sleep=lambda s: None)


def test_robots_disallow_is_respected(malawi_source, settings):
    robots_url = "https://news.example.mw/robots.txt"
    session = FakeSession({robots_url: FakeResponse(200, b"User-agent: *\nDisallow: /feed/\n")})
    assert RobotsChecker(session, settings).allowed(malawi_source.feed_url) is False


def test_robots_allow_and_cache(malawi_source, settings):
    robots_url = "https://news.example.mw/robots.txt"
    session = FakeSession({robots_url: FakeResponse(200, b"User-agent: *\nDisallow: /admin/\n")})
    checker = RobotsChecker(session, settings)
    assert checker.allowed(malawi_source.feed_url) is True
    assert checker.allowed("https://news.example.mw/other") is True
    assert session.calls.count(robots_url) == 1  # fetched once per site


def test_missing_robots_means_allowed(malawi_source, settings):
    assert RobotsChecker(FakeSession({}), settings).allowed(malawi_source.feed_url) is True


def test_unreachable_robots_means_allowed(malawi_source, settings):
    session = FakeSession({"https://news.example.mw/robots.txt": requests.ConnectionError("down")})
    assert RobotsChecker(session, settings).allowed(malawi_source.feed_url) is True


def test_robots_can_be_switched_off(malawi_source, settings):
    session = FakeSession({"https://news.example.mw/robots.txt": FakeResponse(200, b"User-agent: *\nDisallow: /\n")})
    assert RobotsChecker(session, replace(settings, respect_robots=False)).allowed(malawi_source.feed_url) is True
