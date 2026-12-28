"""Ask the Supabase Edge Function `send-push` to notify subscribers.

The scraper only sends the IDs of newly inserted articles plus a shared secret.
The Edge Function holds the VAPID private key and does the real Web Push delivery.
"""

from __future__ import annotations

import os
from datetime import datetime, timezone
from typing import Any

import requests

from .config import Settings
from .logger import get_logger

log = get_logger("notifier")

# GitHub cron runs on UTC. Malawi (CAT) is UTC+2.
#   04:00 UTC -> 06:00 Malawi, 10:00 UTC -> 12:00, 16:00 UTC -> 18:00
UTC_HOUR_TO_SLOT = {4: "06:00", 10: "12:00", 16: "18:00"}
DEFAULT_SLOT = "06:00"
VALID_SLOTS = {"06:00", "12:00", "18:00"}


def current_slot(now: datetime | None = None, env: dict[str, str] | None = None) -> str:
    """Which 'daily briefing' slot is this run serving?"""
    env = env if env is not None else os.environ
    override = (env.get("BRIEFING_SLOT") or "").strip()
    if override in VALID_SLOTS:
        return override
    now = now or datetime.now(timezone.utc)
    return UTC_HOUR_TO_SLOT.get(now.hour, DEFAULT_SLOT)


def trigger_push(
    settings: Settings,
    session: Any,
    article_ids: list[str],
    now: datetime | None = None,
) -> bool:
    """Returns True if the Edge Function accepted the request. Never raises."""
    if not article_ids:
        return False
    if not settings.push_trigger_secret:
        log.info("PUSH_TRIGGER_SECRET not set - skipping push notifications.")
        return False

    url = f"{settings.supabase_url}/functions/v1/send-push"
    body = {"article_ids": article_ids[:200], "slot": current_slot(now)}
    try:
        response = session.post(
            url,
            json=body,
            headers={"x-trigger-secret": settings.push_trigger_secret},
            timeout=60,
        )
    except requests.RequestException as exc:
        log.warning("Could not reach send-push: %s", exc)
        return False

    if response.status_code != 200:
        log.warning("send-push returned HTTP %s: %s", response.status_code, getattr(response, "text", "")[:300])
        return False

    try:
        details = response.json()
    except ValueError:
        details = {}
    log.info("Push notifications requested: %s", details)
    return True
