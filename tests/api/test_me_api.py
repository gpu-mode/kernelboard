"""/api/me/boards: the session user's own standing on their recent boards."""

from types import SimpleNamespace

import flask_login
import pytest

from kernelboard.lib.db import get_db_connection

ALICE = "123456789012345"  # in tests/data.sql, with submissions on all five boards
EVE = "567890123456789"
FIELDS = {"id", "name", "deadline", "gpu_type", "rank", "ranked", "score", "next_score", "latest_submission"}


@pytest.fixture
def sign_in(monkeypatch):
    def _sign_in(identity: str):
        user = SimpleNamespace(is_anonymous=False, is_authenticated=True, get_id=lambda: f"discord:{identity}")
        monkeypatch.setattr(flask_login.utils, "_get_user", lambda: user)

    return _sign_in


def _query(app, sql, params=()):
    with app.app_context():
        conn = get_db_connection()
        with conn, conn.cursor() as cur:
            cur.execute(sql, params)
            return cur.fetchall() if cur.description else None


def test_signed_out_is_401(client):
    response = client.get("/api/me/boards")
    assert response.status_code == 401


def test_signed_in_without_submissions_is_empty(client, sign_in):
    sign_in("999999999999999")
    response = client.get("/api/me/boards")
    assert response.status_code == 200
    assert response.get_json()["data"] == []


def test_lists_only_your_boards_newest_first(app, client, sign_in):
    sign_in(ALICE)
    boards = client.get("/api/me/boards").get_json()["data"]
    expected = _query(
        app,
        """
        SELECT leaderboard_id FROM leaderboard.submission WHERE user_id = %s
        GROUP BY leaderboard_id ORDER BY MAX(submission_time) DESC LIMIT 5
        """,
        (ALICE,),
    )
    assert [b["id"] for b in boards] == [row[0] for row in expected]
    for board in boards:
        # Numbers only: no code, file names or other users' identities.
        assert set(board) == FIELDS
        assert set(board["latest_submission"]) == {"id", "time", "status"}
        submission_id = board["latest_submission"]["id"]
        owner = _query(app, "SELECT user_id FROM leaderboard.submission WHERE id = %s", (submission_id,))
        assert owner == [(ALICE,)]


def test_rank_matches_the_summaries_ranking(app, client, sign_in):
    sign_in(EVE)
    boards = {b["name"]: b for b in client.get("/api/me/boards").get_json()["data"]}
    summaries = {lb["name"]: lb for lb in client.get("/api/leaderboard-summaries").get_json()["data"]["leaderboards"]}
    for name, board in boards.items():
        summary = summaries[name]
        assert board["gpu_type"] == summary["priority_gpu_type"]
        if board["rank"] is None:
            assert board["score"] is None and board["next_score"] is None
            continue
        assert 1 <= board["rank"] <= board["ranked"]
        if board["rank"] <= 3:
            top = next(u for u in summary["top_users"] if u["user_id"] == EVE)
            assert (top["rank"], top["score"]) == (board["rank"], pytest.approx(board["score"]))
        if board["rank"] == 1:
            assert board["next_score"] is None
        else:
            assert board["next_score"] < board["score"]
    # Eve leads histogram in tests/data.sql.
    assert boards["histogram"]["rank"] == 1


def test_latest_submission_status_follows_the_job(app, client, sign_in):
    sign_in(ALICE)
    latest = client.get("/api/me/boards").get_json()["data"][0]["latest_submission"]
    for job_status, shown in [("pending", "pending"), ("running", "running"), ("timed_out", "timed_out"),
                              ("failed", "failed"), ("hacked", "failed")]:
        _query(
            app,
            """
            INSERT INTO leaderboard.submission_job_status (submission_id, status) VALUES (%s, %s)
            ON CONFLICT (submission_id) DO UPDATE SET status = EXCLUDED.status
            """,
            (latest["id"], job_status),
        )
        again = client.get("/api/me/boards").get_json()["data"][0]["latest_submission"]
        assert (again["id"], again["status"]) == (latest["id"], shown)
