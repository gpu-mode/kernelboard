"""
Home page highlights: short announcements shown at the top of gpumode.com.

They come from the HOMEPAGE_HIGHLIGHTS environment variable (a JSON list), not from
the repo: the repo is public, so an announcement committed ahead of time would be
readable on GitHub before its start date. The server returns only highlights whose
start has passed, so a future one never leaves it.

Each entry:
    {"title": "...", "href": "/news/some-post" | "https://...", "text": "...",
     "start": "2027-01-15T17:00:00Z", "end": "2027-02-15T00:00:00Z"}
title, href and start are required; text and end are optional (no end: shown until
removed). See .llms/skills/homepage-highlights.md.
"""

from __future__ import annotations

import json
import logging
from dataclasses import dataclass
from datetime import datetime
from urllib.parse import urlsplit

logger = logging.getLogger(__name__)

ENV_VAR = "HOMEPAGE_HIGHLIGHTS"
MAX_SHOWN = 2
MAX_TITLE = 120
MAX_TEXT = 240


@dataclass(frozen=True)
class Highlight:
    title: str
    href: str
    text: str  # "" when there's none
    start: datetime
    end: datetime | None  # None: until removed


def _instant(value: object) -> datetime | None:
    """An ISO 8601 time with a zone, or None."""
    if not isinstance(value, str):
        return None
    try:
        parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        return None
    return parsed if parsed.tzinfo is not None else None


def _safe_href(value: object) -> str | None:
    """A site path ("/news/x") or an https URL. Browsers treat "//x" and "/\\x" as other sites."""
    if not isinstance(value, str) or value == "" or any(ord(ch) < 0x20 for ch in value):
        return None
    if value.startswith("/"):
        normalized = value.replace("\\", "/")
        if normalized.startswith("//"):
            return None
        parts = urlsplit(normalized)
        return normalized if not parts.scheme and not parts.netloc else None
    parts = urlsplit(value)
    return value if parts.scheme == "https" and parts.netloc else None


def _parse_one(entry: object) -> Highlight | str:
    """The highlight, or why it's invalid (logged without its contents)."""
    if not isinstance(entry, dict):
        return "not an object"
    title = entry.get("title")
    if not isinstance(title, str) or not (0 < len(title.strip()) <= MAX_TITLE):
        return f"title must be 1-{MAX_TITLE} characters"
    href = _safe_href(entry.get("href"))
    if href is None:
        return "href must be a site path like /news/post or an https:// URL"
    text = entry.get("text", "")
    if not isinstance(text, str) or len(text) > MAX_TEXT:
        return f"text must be a string of at most {MAX_TEXT} characters"
    start = _instant(entry.get("start"))
    if start is None:
        return 'start must be an ISO 8601 time with a zone, e.g. "2027-01-15T17:00:00Z"'
    end = None
    if "end" in entry and entry["end"] is not None:
        end = _instant(entry["end"])
        if end is None or end <= start:
            return "end must be an ISO 8601 time with a zone, after start"
    return Highlight(title=title.strip(), href=href, text=text.strip(), start=start, end=end)


def parse_highlights(raw: str) -> list[Highlight]:
    """Every valid highlight in the variable. Invalid ones are skipped and logged by index."""
    if raw.strip() == "":
        return []
    try:
        entries = json.loads(raw)
    except json.JSONDecodeError:
        logger.error("%s is not valid JSON; showing no highlights", ENV_VAR)
        return []
    if not isinstance(entries, list):
        logger.error("%s must be a JSON list; showing no highlights", ENV_VAR)
        return []
    highlights = []
    for index, entry in enumerate(entries):
        parsed = _parse_one(entry)
        if isinstance(parsed, str):
            # The reason only: an announcement's text stays out of the logs.
            logger.error("%s[%d] skipped: %s", ENV_VAR, index, parsed)
        else:
            highlights.append(parsed)
    return highlights


def active_highlights(raw: str, now: datetime) -> list[dict]:
    """What the home page shows now: started, not ended, newest first, at most MAX_SHOWN.
    Dates aren't sent, only what's displayed."""
    live = [h for h in parse_highlights(raw) if h.start <= now and (h.end is None or now < h.end)]
    live.sort(key=lambda h: h.start, reverse=True)
    return [{"title": h.title, "href": h.href, "text": h.text} for h in live[:MAX_SHOWN]]
