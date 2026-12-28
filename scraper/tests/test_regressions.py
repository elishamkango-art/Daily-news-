from scraper.categorizer import detect_topic
from scraper.database import Database
from scraper.scraper import RobotsChecker

from .conftest import FakeResponse, FakeSession


def test_the_word_must_is_not_education():
    assert detect_topic("Government must act now", "") is None


def test_must_the_university_is_education():
    assert detect_topic("MUST opens new campus", "") == "education"


def test_robots_server_error_means_do_not_crawl(malawi_source, settings):
    session = FakeSession({"https://news.example.mw/robots.txt": FakeResponse(503)})
    assert RobotsChecker(session, settings).allowed(malawi_source.feed_url) is False


def test_recent_fingerprints_reads_every_page():
    rows = [{"title_fingerprint": str(i)} for i in range(2500)]

    class Query:
        def select(self, *_): return self
        def gte(self, *_): return self
        def order(self, *_): return self
        def range(self, start, end):
            self.window = rows[start : end + 1]
            return self
        def execute(self):
            return type("R", (), {"data": self.window})()

    client = type("C", (), {"table": lambda self, name: Query()})()
    assert len(Database(client).recent_fingerprints(7)) == 2500
