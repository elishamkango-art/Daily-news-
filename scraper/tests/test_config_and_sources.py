import pytest

from scraper.config import ConfigError, load_settings
from scraper.sources import SOURCES, Source, enabled_sources, validate_sources

GOOD_ENV = {"SUPABASE_URL": "https://abcd1234.supabase.co", "SUPABASE_SERVICE_ROLE_KEY": "real-looking-key"}


def test_valid_env_loads():
    s = load_settings(GOOD_ENV, load_env_file=False)
    assert s.supabase_url == "https://abcd1234.supabase.co"
    assert s.push_trigger_secret is None
    assert s.max_retries == 3


def test_missing_variables_are_all_reported():
    with pytest.raises(ConfigError) as err:
        load_settings({}, load_env_file=False)
    message = str(err.value)
    assert "SUPABASE_URL" in message and "SUPABASE_SERVICE_ROLE_KEY" in message


def test_placeholder_values_are_rejected():
    env = {"SUPABASE_URL": "https://your-project-ref.supabase.co", "SUPABASE_SERVICE_ROLE_KEY": "your-service-role-key"}
    with pytest.raises(ConfigError):
        load_settings(env, load_env_file=False)


def test_http_url_rejected_but_localhost_allowed():
    with pytest.raises(ConfigError):
        load_settings({**GOOD_ENV, "SUPABASE_URL": "http://evil.example.net"}, load_env_file=False)
    assert load_settings({**GOOD_ENV, "SUPABASE_URL": "http://localhost:54321"}, load_env_file=False)


def test_bad_numbers_rejected():
    with pytest.raises(ConfigError):
        load_settings({**GOOD_ENV, "REQUEST_TIMEOUT": "fast"}, load_env_file=False)
    with pytest.raises(ConfigError):
        load_settings({**GOOD_ENV, "MAX_RETRIES": "0"}, load_env_file=False)


def test_shipped_source_list_is_valid():
    validate_sources(SOURCES)
    assert enabled_sources()[0].region == "malawi"  # Malawi first


def test_source_validation_catches_mistakes():
    bad = [
        Source("dup", "A", "http://insecure.example/feed", "https://a.example", "malawi"),
        Source("dup", "B", "https://b.example/feed", "https://b.example", "mars", topic="gossip"),
    ]
    with pytest.raises(ValueError) as err:
        validate_sources(bad)
    text = str(err.value)
    assert "duplicate slug" in text and "https" in text and "region" in text and "topic" in text


def test_reuters_and_ap_are_not_configured():
    slugs = " ".join(s.slug for s in SOURCES)
    assert "reuters" not in slugs and "associated-press" not in slugs
