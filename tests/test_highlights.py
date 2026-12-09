import json
from datetime import datetime, timezone

import pytest

from kernelboard.lib.highlights import MAX_SHOWN, active_highlights, parse_highlights

NOW = datetime(2027, 1, 20, 12, 0, tzinfo=timezone.utc)


def _raw(*entries) -> str:
    return json.dumps(list(entries))


def _entry(**overrides) -> dict:
    entry = {"title": "A thing happened", "href": "/news/a-thing", "text": "Read more", "start": "2027-01-15T17:00:00Z"}
    entry.update(overrides)
    return entry


def test_empty_or_unset_means_no_highlights():
    assert active_highlights("", NOW) == []
    assert active_highlights("   ", NOW) == []
    assert active_highlights("[]", NOW) == []


def test_a_started_highlight_shows_without_its_dates():
    assert active_highlights(_raw(_entry()), NOW) == [
        {"title": "A thing happened", "href": "/news/a-thing", "text": "Read more"}
    ]


def test_a_future_highlight_is_not_shown():
    assert active_highlights(_raw(_entry(start="2027-02-01T00:00:00Z")), NOW) == []


def test_an_ended_highlight_is_not_shown_and_no_end_means_until_removed():
    assert active_highlights(_raw(_entry(end="2027-01-18T00:00:00Z")), NOW) == []
    assert active_highlights(_raw(_entry(end="2027-01-21T00:00:00Z")), NOW) != []
    assert active_highlights(_raw(_entry(end=None)), NOW) != []


def test_newest_first_and_capped():
    entries = [_entry(title=f"T{d}", start=f"2027-01-{d:02d}T00:00:00Z") for d in (3, 10, 7)]
    shown = active_highlights(_raw(*entries), NOW)
    assert [h["title"] for h in shown] == ["T10", "T7"][:MAX_SHOWN]


@pytest.mark.parametrize(
    "href, ok",
    [
        ("/news/post", True),
        ("https://example.com/x", True),
        ("http://example.com/x", False),
        ("//evil.com", False),
        ("/\\evil.com", False),
        ("javascript:alert(1)", False),
        ("news/post", False),
        ("", False),
    ],
)
def test_only_site_paths_and_https_links(href, ok):
    assert (parse_highlights(_raw(_entry(href=href))) != []) == ok


@pytest.mark.parametrize(
    "overrides",
    [
        {"title": ""},
        {"title": "x" * 121},
        {"text": "x" * 241},
        {"start": "2027-01-15"},  # no zone
        {"start": "not a date"},
        {"end": "2027-01-01T00:00:00Z"},  # before start
    ],
)
def test_invalid_entries_are_skipped_and_logged_without_their_text(overrides, caplog):
    entry = _entry(**overrides)
    assert parse_highlights(_raw(entry, _entry(title="Valid"))) == parse_highlights(_raw(_entry(title="Valid")))
    assert "[0] skipped" in caplog.text
    assert entry["title"] not in caplog.text or entry["title"] == ""


def test_not_a_list_or_bad_json_shows_nothing():
    assert active_highlights('{"title": "x"}', NOW) == []
    assert active_highlights("{oops", NOW) == []
