"""Configuration loading and validation for the scraper.

All secrets come from environment variables (or a local .env file when
developing). Nothing secret is ever hardcoded.
"""

from __future__ import annotations

import os
from dataclasses import dataclass
from typing import Mapping

from dotenv import load_dotenv

DEFAULT_USER_AGENT = (
    "DailyNewsMalawiBot/1.0 "
    "(+https://github.com/elishamkango-art/daily-news-malawi; RSS headline reader)"
)

# Values people forget to replace after copying .env.example
_PLACEHOLDER_MARKERS = ("your-", "your_", "changeme", "example.com", "<")


class ConfigError(RuntimeError):
    """Raised when required configuration is missing or invalid."""


@dataclass(frozen=True)
class Settings:
    supabase_url: str
    supabase_service_role_key: str
    push_trigger_secret: str | None = None
    user_agent: str = DEFAULT_USER_AGENT
    request_timeout: float = 15.0
    max_retries: int = 3
    retry_backoff: float = 1.5
    max_articles_per_source: int = 40
    max_article_age_days: int = 7
    retention_days: int = 30
    description_max_chars: int = 280
    respect_robots: bool = True


def _looks_like_placeholder(value: str) -> bool:
    lowered = value.lower()
    return any(marker in lowered for marker in _PLACEHOLDER_MARKERS)


def _get_number(env: Mapping[str, str], name: str, default, cast, minimum, errors):
    raw = env.get(name)
    if raw is None or raw.strip() == "":
        return default
    try:
        value = cast(raw)
    except ValueError:
        errors.append(f"{name} must be a number (got {raw!r}).")
        return default
    if value < minimum:
        errors.append(f"{name} must be >= {minimum} (got {value}).")
        return default
    return value


def load_settings(env: Mapping[str, str] | None = None, *, load_env_file: bool = True) -> Settings:
    """Read and validate settings. Raises ConfigError listing every problem."""
    if env is None:
        if load_env_file:
            load_dotenv()
        env = os.environ

    errors: list[str] = []

    url = (env.get("SUPABASE_URL") or "").strip().rstrip("/")
    if not url:
        errors.append("SUPABASE_URL is missing.")
    elif not (url.startswith("https://") or url.startswith("http://localhost") or url.startswith("http://127.0.0.1")):
        errors.append("SUPABASE_URL must start with https:// (e.g. https://abcd1234.supabase.co).")
    elif _looks_like_placeholder(url):
        errors.append("SUPABASE_URL still contains a placeholder value.")

    key = (env.get("SUPABASE_SERVICE_ROLE_KEY") or "").strip()
    if not key:
        errors.append("SUPABASE_SERVICE_ROLE_KEY is missing.")
    elif _looks_like_placeholder(key):
        errors.append("SUPABASE_SERVICE_ROLE_KEY still contains a placeholder value.")

    secret = (env.get("PUSH_TRIGGER_SECRET") or "").strip() or None
    if secret and _looks_like_placeholder(secret):
        errors.append("PUSH_TRIGGER_SECRET still contains a placeholder value.")

    timeout = _get_number(env, "REQUEST_TIMEOUT", 15.0, float, 1, errors)
    retries = _get_number(env, "MAX_RETRIES", 3, int, 1, errors)
    per_source = _get_number(env, "MAX_ARTICLES_PER_SOURCE", 40, int, 1, errors)
    max_age = _get_number(env, "MAX_ARTICLE_AGE_DAYS", 7, int, 1, errors)
    retention = _get_number(env, "RETENTION_DAYS", 30, int, 1, errors)

    robots_raw = (env.get("RESPECT_ROBOTS") or "true").strip().lower()
    if robots_raw not in {"true", "false", "1", "0", "yes", "no"}:
        errors.append("RESPECT_ROBOTS must be true or false.")
    respect_robots = robots_raw in {"true", "1", "yes"}

    if errors:
        raise ConfigError("Invalid configuration:\n - " + "\n - ".join(errors))

    return Settings(
        supabase_url=url,
        supabase_service_role_key=key,
        push_trigger_secret=secret,
        user_agent=(env.get("SCRAPER_USER_AGENT") or DEFAULT_USER_AGENT).strip(),
        request_timeout=timeout,
        max_retries=retries,
        max_articles_per_source=per_source,
        max_article_age_days=max_age,
        retention_days=retention,
        respect_robots=respect_robots,
    )
