"""
/api/community: what the home page says about the community, in one request.

- discord_members: the invite's approximate member count (public, no token).
- lectures: the recorded lectures in the YouTube uploads feed (the latest ~15
  uploads), and the lecture count, which is the highest lecture number.
- youtube_subscribers: the channel's subscriber count from the YouTube Data API
  (YouTube rounds it publicly), or null when YOUTUBE_API_KEY isn't set.
- upcoming: the Discord scheduled events as /api/events serves them, each with a
  watch_url. Lectures stream on YouTube, never on Discord: the watch_url is the
  scheduled YouTube stream with the event's title (they're created with the same
  name), or the channel's streams page until that stream is in the feed.
- highlights: the live announcements from HOMEPAGE_HIGHLIGHTS (kernelboard/lib/highlights.py).

Cache: in-process, one slot per upstream, like events.py. Each worker refreshes
a slot at most once an hour (two small GETs per worker per hour), so sharing it
through Redis would buy nothing but another network hop and failure mode on the
home page's path. A failed refresh keeps the last good value (null until the
first success) and retries after RETRY_SECONDS, so a hanging upstream costs one
slow request per worker per retry, not every request.
"""

import logging
import os
import re
import time
import xml.etree.ElementTree as ET
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from typing import Any, Callable

import requests
from flask import Blueprint

from kernelboard.api.events import YOUTUBE_STREAMS_URL, _get_discord_events, _parse_datetime
from kernelboard.lib.highlights import ENV_VAR as HIGHLIGHTS_ENV_VAR
from kernelboard.lib.highlights import active_highlights
from kernelboard.lib.status_code import http_success

logger = logging.getLogger(__name__)

community_bp = Blueprint("community_api", __name__, url_prefix="/community")

DISCORD_INVITE_URL = "https://discord.com/api/v10/invites/gpumode?with_counts=true"
YOUTUBE_CHANNEL_ID = "UCJgIbYl6C5no72a0NUAPcTA"
YOUTUBE_FEED_URL = f"https://www.youtube.com/feeds/videos.xml?channel_id={YOUTUBE_CHANNEL_ID}"
YOUTUBE_STATS_URL = f"https://www.googleapis.com/youtube/v3/channels?part=statistics&id={YOUTUBE_CHANNEL_ID}"
TTL_SECONDS = 3600
RETRY_SECONDS = 300
TIMEOUT_SECONDS = (2, 3)  # connect, read
MAX_FEED_BYTES = 2_000_000  # the feed is ~20 KB

_NS = {
    "atom": "http://www.w3.org/2005/Atom",
    "media": "http://search.yahoo.com/mrss/",
    "yt": "http://www.youtube.com/xml/schemas/2015",
}
# "Lecture 125: Formalizing PTX in lean", "Lecture 122:Disaggregated Quantization".
# The feed also holds clips and re-uploads under other titles; those don't count.
_LECTURE_TITLE = re.compile(r"^Lecture (\d+)\b\s*[:\-–—]?\s*(.*)$")
_VIDEO_ID = re.compile(r"^[A-Za-z0-9_-]+$")

# What a failed refresh can raise: network/HTTP errors (and requests' JSON
# decode error, which is one), a payload of the wrong shape, unparseable XML.
_UPSTREAM_ERRORS = (requests.RequestException, ValueError, ET.ParseError)


def _now() -> float:
    return time.monotonic()


# ---------------------------------------------------------------------------
# Parsing: each upstream's payload into our shape, or ValueError.
# ---------------------------------------------------------------------------


def parse_member_count(payload: Any) -> int:
    count = payload.get("approximate_member_count") if isinstance(payload, dict) else None
    if not isinstance(count, int) or isinstance(count, bool) or count < 0:
        raise ValueError("Discord invite has no approximate_member_count")
    return count


def parse_lectures_feed(xml: bytes) -> dict:
    """The feed's recorded lectures, newest first, one per lecture number, and its
    scheduled streams (not aired yet) as {title, url}."""
    root = ET.fromstring(xml)
    if root.tag != f"{{{_NS['atom']}}}feed":
        raise ValueError(f"not an Atom feed: {root.tag}")
    by_number: dict[int, tuple[datetime, dict]] = {}
    scheduled: list[dict] = []
    for entry in root.findall("atom:entry", _NS):
        title = entry.findtext("atom:title", "", _NS).strip()
        video_id = entry.findtext("yt:videoId", "", _NS).strip()
        if not _VIDEO_ID.match(video_id):
            continue
        url = f"https://www.youtube.com/watch?v={video_id}"
        # A scheduled stream sits in the feed with no views until it airs.
        statistics = entry.find("media:group/media:community/media:statistics", _NS)
        if statistics is not None and statistics.get("views") == "0":
            scheduled.append({"title": title, "url": url})
            continue
        match = _LECTURE_TITLE.match(title)
        published = _parse_datetime(entry.findtext("atom:published", "", _NS).strip())
        if match is None or published is None:
            continue
        number = int(match.group(1))
        previous = by_number.get(number)
        # A lecture uploaded twice keeps its first upload: when it happened.
        if previous is not None and previous[0] <= published:
            continue
        by_number[number] = (
            published,
            {
                "number": number,
                "title": match.group(2).strip(),
                "url": url,
                "published": published.isoformat(),
            },
        )
    if not by_number:
        raise ValueError("no lectures in the YouTube feed")
    newest_first = sorted(by_number.values(), key=lambda pair: pair[0], reverse=True)
    return {"count": max(by_number), "recent": [lecture for _, lecture in newest_first], "scheduled": scheduled}


def _title_key(title: str) -> str:
    return " ".join(title.split()).casefold()


def with_watch_urls(events: list, scheduled: list[dict]) -> list:
    """Each event, plus where to watch it: its scheduled YouTube stream (same title),
    else the channel's streams page."""
    by_title = {_title_key(stream["title"]): stream["url"] for stream in scheduled}
    return [
        {**event, "watch_url": by_title.get(_title_key(str(event.get("name") or "")), YOUTUBE_STREAMS_URL)}
        for event in events
    ]


def parse_subscriber_count(payload: Any) -> int | None:
    """The channel's subscriber count; None if the channel hides it."""
    items = payload.get("items") if isinstance(payload, dict) else None
    if not isinstance(items, list) or not items or not isinstance(items[0], dict):
        raise ValueError("YouTube channels response has no items")
    statistics = items[0].get("statistics")
    if not isinstance(statistics, dict):
        raise ValueError("YouTube channel has no statistics")
    if statistics.get("hiddenSubscriberCount") is True:
        return None
    count = statistics.get("subscriberCount")
    # The API sends counts as decimal strings.
    if not isinstance(count, str) or not count.isdigit():
        raise ValueError("YouTube channel has no subscriberCount")
    return int(count)


def fetch_subscribers() -> int | None:
    key = os.environ.get("YOUTUBE_API_KEY", "")
    if key == "":
        return None  # optional: no key, no number (and no request)
    # The key goes in a header, not the URL, so it can't end up in an error message or log.
    response = requests.get(YOUTUBE_STATS_URL, headers={"X-Goog-Api-Key": key}, timeout=TIMEOUT_SECONDS)
    response.raise_for_status()
    return parse_subscriber_count(response.json())


def fetch_member_count() -> int:
    response = requests.get(DISCORD_INVITE_URL, timeout=TIMEOUT_SECONDS)
    response.raise_for_status()
    return parse_member_count(response.json())


def fetch_lectures() -> dict:
    response = requests.get(YOUTUBE_FEED_URL, timeout=TIMEOUT_SECONDS)
    response.raise_for_status()
    if len(response.content) > MAX_FEED_BYTES:
        raise ValueError(f"YouTube feed is {len(response.content)} bytes")
    return parse_lectures_feed(response.content)


# ---------------------------------------------------------------------------
# Cache
# ---------------------------------------------------------------------------


class Source:
    """One upstream's last good value. Lifetime: the worker process."""

    def __init__(self, name: str, fetch: Callable[[], Any]):
        self.name = name
        self.fetch = fetch
        self.value: Any = None  # the last good value; None until the first success
        self.refresh_at = 0.0  # _now() after which the next request refreshes it

    def refresh(self, now: float) -> None:
        try:
            self.value = self.fetch()
            self.refresh_at = now + TTL_SECONDS
        except _UPSTREAM_ERRORS as e:
            logger.warning("community: %s refresh failed, keeping the last value: %s", self.name, e)
            self.refresh_at = now + RETRY_SECONDS


discord_members = Source("discord", fetch_member_count)
lectures = Source("youtube", fetch_lectures)
youtube_subscribers = Source("youtube_stats", fetch_subscribers)


def _upcoming() -> list:
    # events.py keeps its own 5-minute cache and stale fallback for network errors.
    try:
        return _get_discord_events()
    except Exception:
        logger.exception("community: Discord events failed")
        return []


@community_bp.route("", methods=["GET"])
def community():
    now = _now()
    # The upstreams are independent: wait for all of them at once, not one after another.
    with ThreadPoolExecutor(max_workers=4) as pool:
        upcoming = pool.submit(_upcoming)
        for source in (discord_members, lectures, youtube_subscribers):
            if now >= source.refresh_at:
                pool.submit(source.refresh, now)
    feed = lectures.value
    return http_success(
        data={
            "discord_members": discord_members.value,
            "lectures": None if feed is None else {"count": feed["count"], "recent": feed["recent"]},
            "youtube_subscribers": youtube_subscribers.value,
            "upcoming": with_watch_urls(upcoming.result(), [] if feed is None else feed["scheduled"]),
            "highlights": active_highlights(os.environ.get(HIGHLIGHTS_ENV_VAR, ""), datetime.now(timezone.utc)),
        }
    )
