"""/api/community: Discord member count and YouTube lectures behind an hourly
in-process cache, plus the Discord scheduled events. Outbound HTTP is mocked."""

import json
from unittest.mock import patch

import pytest
import requests
from flask import Blueprint, Flask

from kernelboard.api import community
from kernelboard.api.community import community_bp

INVITE = {"code": "gpumode", "approximate_member_count": 32053, "approximate_presence_count": 3406}


def _entry(video_id: str, title: str, published: str, views: str = "1200") -> str:
    return f"""
 <entry>
  <id>yt:video:{video_id}</id>
  <yt:videoId>{video_id}</yt:videoId>
  <title>{title}</title>
  <link rel="alternate" href="https://www.youtube.com/watch?v={video_id}"/>
  <published>{published}</published>
  <media:group>
   <media:title>{title}</media:title>
   <media:community>
    <media:starRating count="7" average="5.00" min="1" max="5"/>
    <media:statistics views="{views}"/>
   </media:community>
  </media:group>
 </entry>"""


def _feed(*entries: str) -> bytes:
    return (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<feed xmlns:yt="http://www.youtube.com/xml/schemas/2015" '
        'xmlns:media="http://search.yahoo.com/mrss/" xmlns="http://www.w3.org/2005/Atom">\n'
        " <title>GPU MODE</title>" + "".join(entries) + "\n</feed>\n"
    ).encode()


# Shaped like the real feed: a scheduled stream (no views yet), clips under
# other titles, and lectures uploaded twice.
FEED = _feed(
    _entry("sched000001", "Lecture 126: Not aired yet", "2026-12-07T00:06:32+00:00", views="0"),
    _entry("clip0000001", "PTX in Lean", "2026-12-05T09:14:18+00:00"),
    _entry("lect0000125", "Lecture 125: Formalizing PTX in lean", "2026-12-04T21:25:39+00:00"),
    _entry("reup0000125", "Lecture 125 - Formalizing PTX in Lean (re-upload)", "2026-12-06T10:00:00+00:00"),
    _entry("lect0000122", "Lecture 122:Disaggregated Quantization", "2026-11-13T19:56:31+00:00"),
    _entry("clip0000002", "Lectures we liked", "2026-11-10T00:00:00+00:00"),
)


def _response(status: int = 200, body: bytes = b"") -> requests.Response:
    response = requests.Response()
    response.status_code = status
    response._content = body
    response.url = "https://example.test"
    return response


class Upstream:
    """Answers requests.get by URL; each answer is a Response or an exception."""

    def __init__(self, discord, youtube, stats=None):
        self.answers = {community.DISCORD_INVITE_URL: discord, community.YOUTUBE_FEED_URL: youtube}
        if stats is not None:
            self.answers[community.YOUTUBE_STATS_URL] = stats
        self.calls: list[str] = []
        self.headers: dict[str, dict] = {}

    def get(self, url, timeout, headers=None):
        assert timeout == community.TIMEOUT_SECONDS
        self.calls.append(url)
        self.headers[url] = headers or {}
        answer = self.answers[url]
        if isinstance(answer, Exception):
            raise answer
        return answer


@pytest.fixture
def clock(monkeypatch):
    now = {"t": 1000.0}
    monkeypatch.setattr(community, "_now", lambda: now["t"])
    return now


@pytest.fixture(autouse=True)
def fresh_cache(monkeypatch):
    for source in (community.discord_members, community.lectures, community.youtube_subscribers):
        monkeypatch.setattr(source, "value", None)
        monkeypatch.setattr(source, "refresh_at", 0.0)
    monkeypatch.setattr(community, "_get_discord_events", lambda: [])
    monkeypatch.delenv("YOUTUBE_API_KEY", raising=False)
    monkeypatch.delenv("HOMEPAGE_HIGHLIGHTS", raising=False)


def _get(upstream: Upstream) -> dict:
    app = Flask(__name__)
    api = Blueprint("community_test_api", __name__, url_prefix="/api")
    api.register_blueprint(community_bp)
    app.register_blueprint(api)
    with patch("kernelboard.api.community.requests.get", upstream.get):
        response = app.test_client().get("/api/community")
    assert response.status_code == 200  # never fails the page
    return response.get_json()["data"]


def _ok() -> Upstream:
    return Upstream(_response(body=json.dumps(INVITE).encode()), _response(body=FEED))


def test_success_parses_members_and_lectures(clock):
    data = _get(_ok())
    assert data["discord_members"] == 32053
    assert data["lectures"] == {
        "count": 125,
        "recent": [
            {
                "number": 125,
                "title": "Formalizing PTX in lean",
                "url": "https://www.youtube.com/watch?v=lect0000125",
                "published": "2026-12-04T21:25:39+00:00",
            },
            {
                "number": 122,
                "title": "Disaggregated Quantization",
                "url": "https://www.youtube.com/watch?v=lect0000122",
                "published": "2026-11-13T19:56:31+00:00",
            },
        ],
    }
    assert data["upcoming"] == []


def test_upcoming_lectures_come_from_the_events_api(clock, monkeypatch):
    events = [
        {
            "id": "1",
            "name": "Talk",
            "description": "",
            "scheduled_start_time": "2099-01-01T00:00:00+00:00",
            "scheduled_end_time": None,
            "event_url": "https://discord.com/events/1/1",
        }
    ]
    monkeypatch.setattr(community, "_get_discord_events", lambda: events)
    assert _get(_ok())["upcoming"] == [{**events[0], "watch_url": "https://www.youtube.com/@GPUMODE/streams"}]

    def broken():
        raise RuntimeError("Discord said no")

    monkeypatch.setattr(community, "_get_discord_events", broken)
    assert _get(_ok())["upcoming"] == []


def test_an_upcoming_lecture_links_to_its_scheduled_youtube_stream(clock, monkeypatch):
    def event(event_id, name):
        return {
            "id": event_id,
            "name": name,
            "description": "",
            "scheduled_start_time": "2099-01-01T00:00:00+00:00",
            "scheduled_end_time": None,
            "event_url": f"https://discord.com/events/1/{event_id}",
        }

    # Same title as the scheduled stream, up to case and spacing; and one not on YouTube yet.
    monkeypatch.setattr(
        community, "_get_discord_events", lambda: [event("1", "lecture 126:  not aired yet"), event("2", "Later")]
    )
    upcoming = _get(_ok())["upcoming"]
    assert [e["watch_url"] for e in upcoming] == [
        "https://www.youtube.com/watch?v=sched000001",
        "https://www.youtube.com/@GPUMODE/streams",
    ]


def test_no_feed_still_sends_every_lecture_to_youtube(clock, monkeypatch):
    monkeypatch.setattr(community, "_get_discord_events", lambda: [{"id": "1", "name": "Talk"}])
    data = _get(Upstream(_response(body=json.dumps(INVITE).encode()), requests.Timeout("youtube")))
    assert data["lectures"] is None
    assert data["upcoming"][0]["watch_url"] == "https://www.youtube.com/@GPUMODE/streams"


def test_timeouts_give_nulls_never_an_error(clock):
    upstream = Upstream(requests.Timeout("discord"), requests.ConnectTimeout("youtube"))
    data = _get(upstream)
    assert data == {
        "discord_members": None,
        "lectures": None,
        "youtube_subscribers": None,
        "upcoming": [],
        "highlights": [],
    }
    assert len(upstream.calls) == 2


@pytest.mark.parametrize(
    "discord",
    [
        _response(body=b"<html>rate limited</html>"),  # not JSON
        _response(body=b'{"code": "gpumode"}'),  # no count
        _response(body=b'{"approximate_member_count": "32053"}'),  # wrong type
        _response(body=b"[]"),
        _response(status=429, body=b'{"message": "You are being rate limited."}'),
    ],
)
def test_malformed_discord_payloads_give_null(clock, discord):
    data = _get(Upstream(discord, _response(body=FEED)))
    assert data["discord_members"] is None
    assert data["lectures"]["count"] == 125


@pytest.mark.parametrize(
    "youtube",
    [
        _response(body=b"<feed><entry>"),  # truncated XML
        _response(body=b"<html><body>Not a feed</body></html>"),
        _response(body=_feed(_entry("clip0000001", "PTX in Lean", "2026-12-05T09:14:18+00:00"))),  # no lectures
        _response(status=500, body=b"oops"),
    ],
)
def test_malformed_youtube_feeds_give_null(clock, youtube):
    data = _get(Upstream(_response(body=json.dumps(INVITE).encode()), youtube))
    assert data["lectures"] is None
    assert data["discord_members"] == 32053


def test_cache_hit_within_the_hour_makes_no_requests(clock):
    first = _ok()
    _get(first)
    assert len(first.calls) == 2
    clock["t"] += community.TTL_SECONDS - 1
    again = Upstream(requests.Timeout("unused"), requests.Timeout("unused"))
    data = _get(again)
    assert again.calls == []
    assert data["discord_members"] == 32053


def test_cache_expires_after_the_hour(clock):
    _get(_ok())
    clock["t"] += community.TTL_SECONDS
    later = Upstream(
        _response(body=json.dumps({**INVITE, "approximate_member_count": 32100}).encode()),
        _response(body=FEED),
    )
    data = _get(later)
    assert len(later.calls) == 2
    assert data["discord_members"] == 32100


def test_failed_refresh_keeps_the_last_good_value_and_backs_off(clock):
    _get(_ok())
    clock["t"] += community.TTL_SECONDS
    down = Upstream(requests.ConnectionError("down"), _response(body=b"not xml"))
    data = _get(down)
    assert len(down.calls) == 2
    assert data["discord_members"] == 32053
    assert data["lectures"]["count"] == 125

    # A failure retries after RETRY_SECONDS, not on every request.
    clock["t"] += community.RETRY_SECONDS - 1
    still_down = Upstream(requests.ConnectionError("down"), requests.ConnectionError("down"))
    _get(still_down)
    assert still_down.calls == []
    clock["t"] += 1
    back = _ok()
    _get(back)
    assert len(back.calls) == 2


# ---- YouTube subscribers (optional API key) ----

STATS = {
    "items": [
        {"id": community.YOUTUBE_CHANNEL_ID, "statistics": {"subscriberCount": "35400", "hiddenSubscriberCount": False}}
    ]
}


def test_no_api_key_means_no_subscriber_count_and_no_request(clock):
    upstream = _ok()
    data = _get(upstream)
    assert data["youtube_subscribers"] is None
    assert community.YOUTUBE_STATS_URL not in upstream.calls


def test_api_key_fetches_subscribers_with_the_key_in_a_header(clock, monkeypatch):
    monkeypatch.setenv("YOUTUBE_API_KEY", "test-key-123")
    upstream = Upstream(
        _response(body=json.dumps(INVITE).encode()), _response(body=FEED), _response(body=json.dumps(STATS).encode())
    )
    data = _get(upstream)
    assert data["youtube_subscribers"] == 35400
    assert upstream.headers[community.YOUTUBE_STATS_URL] == {"X-Goog-Api-Key": "test-key-123"}
    assert "key=" not in community.YOUTUBE_STATS_URL  # never in the URL, so never in an error message


def test_a_hidden_subscriber_count_is_null(clock, monkeypatch):
    monkeypatch.setenv("YOUTUBE_API_KEY", "k")
    hidden = {"items": [{"statistics": {"hiddenSubscriberCount": True}}]}
    upstream = Upstream(
        _response(body=json.dumps(INVITE).encode()), _response(body=FEED), _response(body=json.dumps(hidden).encode())
    )
    assert _get(upstream)["youtube_subscribers"] is None


def test_a_failed_stats_call_keeps_the_page_and_does_not_log_the_key(clock, monkeypatch, caplog):
    monkeypatch.setenv("YOUTUBE_API_KEY", "secret-key-xyz")
    upstream = Upstream(
        _response(body=json.dumps(INVITE).encode()), _response(body=FEED), _response(status=403, body=b"{}")
    )
    data = _get(upstream)
    assert data["youtube_subscribers"] is None
    assert data["discord_members"] == 32053
    assert "youtube_stats refresh failed" in caplog.text
    assert "secret-key-xyz" not in caplog.text


# ---- Highlights ----


def test_only_started_highlights_are_sent_and_future_text_never_leaves_the_server(clock, monkeypatch):
    monkeypatch.setenv(
        "HOMEPAGE_HIGHLIGHTS",
        json.dumps(
            [
                {"title": "Live one", "href": "/news/live-one", "text": "Out now", "start": "2020-01-01T00:00:00Z"},
                {"title": "Not yet announced", "href": "/news/later", "start": "2999-01-01T00:00:00Z"},
            ]
        ),
    )
    app = Flask(__name__)
    api = Blueprint("community_hl_api", __name__, url_prefix="/api")
    api.register_blueprint(community_bp)
    app.register_blueprint(api)
    with patch("kernelboard.api.community.requests.get", _ok().get):
        response = app.test_client().get("/api/community")
    assert response.get_json()["data"]["highlights"] == [
        {"title": "Live one", "href": "/news/live-one", "text": "Out now"}
    ]
    assert b"Not yet announced" not in response.data and b"/news/later" not in response.data


def test_malformed_highlights_never_break_the_page(clock, monkeypatch):
    monkeypatch.setenv("HOMEPAGE_HIGHLIGHTS", "{not json")
    data = _get(_ok())
    assert data["highlights"] == []
    assert data["discord_members"] == 32053
