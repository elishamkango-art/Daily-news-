"""Logging helpers, including GitHub Actions annotations."""

from __future__ import annotations

import logging
import os
import sys


def setup_logging(level: str | None = None) -> None:
    """Configure root logging once. Level comes from LOG_LEVEL (default INFO)."""
    chosen = (level or os.environ.get("LOG_LEVEL") or "INFO").upper()
    logging.basicConfig(
        level=getattr(logging, chosen, logging.INFO),
        format="%(asctime)s %(levelname)-8s %(name)s: %(message)s",
        datefmt="%Y-%m-%d %H:%M:%S",
        stream=sys.stdout,
        force=True,
    )


def get_logger(name: str) -> logging.Logger:
    return logging.getLogger(f"dnm.{name}")


def gha_annotation(level: str, title: str, message: str) -> None:
    """Print a GitHub Actions annotation (shows up on the run summary page).

    Outside GitHub Actions this does nothing, so local runs stay clean.
    level: 'notice', 'warning' or 'error'.
    """
    if os.environ.get("GITHUB_ACTIONS") != "true":
        return
    safe = message.replace("%", "%25").replace("\r", "%0D").replace("\n", "%0A")
    print(f"::{level} title={title}::{safe}", flush=True)
