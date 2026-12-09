"""
/api/me/boards: the signed-in user's own standing on the boards they submitted
to most recently. Only the session user's rows, and only numbers: no code, no
file names, nothing about other users beyond the public score one rank up
(which the public leaderboard page shows anyway).
"""

import logging

from flask import Blueprint
from flask_login import login_required

from kernelboard.api.leaderboard_summaries import ranked_users_ctes
from kernelboard.lib.auth_utils import get_id_and_username_from_session
from kernelboard.lib.db import get_db_connection
from kernelboard.lib.status_code import http_success

logger = logging.getLogger(__name__)

me_bp = Blueprint("me_api", __name__, url_prefix="/me")

# The home page's "Your boards" table: the boards you submitted to last.
BOARD_LIMIT = 5
# Ranking a handful of boards is about the summaries' active-board query; same cap.
QUERY_TIMEOUT_MS = 3000

# A submission's state as the table words it. Job statuses come from the cluster
# manager (pending, running, succeeded, failed, timed_out, hacked); submissions
# from before job tracking only have `done` and their runs.
_LATEST_SUBMISSION_STATUS = """
            CASE
                WHEN j.status IN ('pending', 'running', 'timed_out') THEN j.status
                WHEN j.status IN ('failed', 'hacked') OR s.status = 'hacked' THEN 'failed'
                WHEN NOT COALESCE(s.done, FALSE) THEN 'running'
                WHEN EXISTS (
                    SELECT 1 FROM leaderboard.runs r
                    WHERE r.submission_id = s.id AND NOT r.passed
                ) THEN 'failed'
                WHEN EXISTS (
                    SELECT 1 FROM leaderboard.runs r WHERE r.submission_id = s.id
                ) THEN 'passed'
                ELSE 'failed'
            END"""


def _boards_query() -> str:
    return (
        """
        WITH
        my_boards AS (
            SELECT leaderboard_id, MAX(submission_time) AS last_time
            FROM leaderboard.submission
            WHERE user_id = %(user_id)s
            GROUP BY leaderboard_id
            ORDER BY last_time DESC, leaderboard_id DESC
            LIMIT %(limit)s
        ),
        latest AS (
            SELECT DISTINCT ON (s.leaderboard_id)
                s.leaderboard_id,
                s.id,
                s.submission_time,"""
        + _LATEST_SUBMISSION_STATUS
        + """ AS status
            FROM leaderboard.submission s
            LEFT JOIN leaderboard.submission_job_status j ON j.submission_id = s.id
            WHERE s.user_id = %(user_id)s
                AND s.leaderboard_id IN (SELECT leaderboard_id FROM my_boards)
            ORDER BY s.leaderboard_id, s.submission_time DESC, s.id DESC
        ),"""
        + ranked_users_ctes("(SELECT leaderboard_id FROM my_boards)")
        + """,
        ranked_counts AS (
            SELECT leaderboard_id, COUNT(*) AS ranked
            FROM ranked_users
            GROUP BY leaderboard_id
        ),
        mine AS (
            SELECT leaderboard_id, user_rank, score
            FROM ranked_users
            WHERE user_id = %(user_id)s
        )
        SELECT
            b.leaderboard_id,
            l.name,
            l.deadline,
            p.gpu_type,
            m.user_rank,
            COALESCE(c.ranked, 0),
            m.score::float8,
            ahead.score::float8,
            ls.id,
            ls.submission_time,
            ls.status
        FROM my_boards b
        JOIN leaderboard.leaderboard l ON l.id = b.leaderboard_id
        JOIN latest ls ON ls.leaderboard_id = b.leaderboard_id
        LEFT JOIN priority_gpu p ON p.leaderboard_id = b.leaderboard_id
        LEFT JOIN ranked_counts c ON c.leaderboard_id = b.leaderboard_id
        LEFT JOIN mine m ON m.leaderboard_id = b.leaderboard_id
        -- The score one rank up: the slowest score that is still faster than yours.
        LEFT JOIN LATERAL (
            SELECT MAX(r.score) AS score
            FROM ranked_users r
            WHERE r.leaderboard_id = b.leaderboard_id AND r.score < m.score
        ) ahead ON TRUE
        ORDER BY b.last_time DESC, b.leaderboard_id DESC
        """
    )


def list_my_boards(user_id: str) -> list[dict]:
    conn = get_db_connection()
    with conn.cursor() as cur:
        # Like the summaries: compiling the ranking query costs more than running it,
        # and a slow ranking must not hold the worker. Both last only this transaction.
        cur.execute("SET LOCAL jit = off")
        cur.execute("SELECT set_config('statement_timeout', %s, true)", (str(QUERY_TIMEOUT_MS),))
        cur.execute(_boards_query(), {"user_id": user_id, "limit": BOARD_LIMIT})
        rows = cur.fetchall()
    return [
        {
            "id": row[0],
            "name": row[1],
            "deadline": row[2].isoformat(),
            "gpu_type": row[3],
            "rank": row[4],  # null: no ranked run on the board's GPU yet
            "ranked": row[5],  # how many users are ranked there
            "score": row[6],  # your best, in seconds; null when unranked
            "next_score": row[7],  # the score one rank up; null for first place or unranked
            "latest_submission": {"id": row[8], "time": row[9].isoformat(), "status": row[10]},
        }
        for row in rows
    ]


@me_bp.route("/boards", methods=["GET"])
@login_required
def my_boards():
    user_id, _ = get_id_and_username_from_session()
    return http_success(data=list_my_boards(user_id))
