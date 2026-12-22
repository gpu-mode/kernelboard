"""
Test servers. By default each session starts throwaway Postgres and Redis
containers on free host ports, so only Docker is needed. To use servers you
already run instead, set:

  KB_TEST_DATABASE_URL  Postgres server URL. Tests create and drop databases
                        on it, and load tests/data.sql with the host `psql`.
  KB_TEST_REDIS_URL     Redis database URL. Tests FLUSH it before every test.
"""

import contextlib
import logging
import os
import secrets
import subprocess
import time
from pathlib import Path
from urllib.parse import urlparse

import psycopg2
import pytest
import redis

from kernelboard import create_app

DATA_SQL = Path(__file__).parent / "data.sql"


def _with_database(server_url: str, database: str) -> str:
    return urlparse(server_url)._replace(path=f"/{database}").geturl()


def _execute_sql(url: str, sql: str):
    conn = psycopg2.connect(url)
    conn.autocommit = True  # CREATE/DROP DATABASE can't run in a transaction.
    try:
        with conn.cursor() as cur:
            cur.execute(sql)
    finally:
        conn.close()


@contextlib.contextmanager
def _container(port: int, *docker_run_args: str):
    """Runs a throwaway container with `port` published on a free localhost
    port. Yields (container id, host port) and removes the container after."""
    hint = "Start Docker, or set KB_TEST_DATABASE_URL and KB_TEST_REDIS_URL to use your own servers."
    try:
        container = subprocess.run(
            ["docker", "run", "--detach", "--rm", f"--publish=127.0.0.1::{port}", *docker_run_args],
            check=True, capture_output=True, text=True,
        ).stdout.strip()
    except FileNotFoundError:
        pytest.exit(f"Tests need Docker, but `docker` is not installed. {hint}", returncode=1)
    except subprocess.CalledProcessError as e:
        pytest.exit(f"Could not start a test container: {e.stderr.strip()}\n{hint}", returncode=1)
    try:
        address = subprocess.run(
            ["docker", "port", container, f"{port}/tcp"], check=True, capture_output=True, text=True,
        ).stdout.split()[0]  # e.g. "127.0.0.1:55012"
        yield container, int(address.rsplit(":", 1)[1])
    finally:
        subprocess.run(["docker", "rm", "--force", container], capture_output=True)


def _wait_until_ready(connect, timeout_s: float = 30):
    deadline = time.monotonic() + timeout_s
    while True:
        try:
            return connect()
        except Exception:
            if time.monotonic() > deadline:
                raise
            time.sleep(0.2)


@pytest.fixture(scope="session")
def template_db():
    """Yields (server URL, template database name). The template holds
    tests/data.sql; every test gets its own fast copy of it."""
    with contextlib.ExitStack() as cleanup:
        server_url = os.environ.get("KB_TEST_DATABASE_URL")
        if server_url:
            psql = ["psql"]
            psql_server_url = server_url
        else:
            container, port = cleanup.enter_context(_container(
                5432, "--env=POSTGRES_HOST_AUTH_METHOD=trust", "--tmpfs=/var/lib/postgresql/data", "postgres:16",
            ))
            server_url = f"postgresql://postgres@127.0.0.1:{port}/postgres"
            _wait_until_ready(lambda: psycopg2.connect(server_url).close())
            # Load data with the container's psql so the host needs none.
            psql = ["docker", "exec", "--interactive", container, "psql"]
            psql_server_url = "postgresql://postgres@localhost/postgres"

        template = f"kernelboard_template_{secrets.token_hex(4)}"
        _execute_sql(server_url, f"CREATE DATABASE {template}")
        cleanup.callback(_execute_sql, server_url, f"DROP DATABASE {template}")
        with DATA_SQL.open("rb") as data:
            subprocess.run(
                [*psql, "--quiet", "--set=ON_ERROR_STOP=1", f"--dbname={_with_database(psql_server_url, template)}"],
                stdin=data, stdout=subprocess.DEVNULL, check=True,
            )
        yield server_url, template


@pytest.fixture(scope="session")
def redis_url():
    url = os.environ.get("KB_TEST_REDIS_URL")
    if url:
        yield url
        return
    with _container(6379, "--tmpfs=/data", "redis:7-alpine") as (_, port):
        url = f"redis://127.0.0.1:{port}/0"
        _wait_until_ready(lambda: redis.from_url(url).ping())
        yield url


@pytest.fixture
def app(template_db, redis_url, monkeypatch):
    """An app on a fresh copy of the template DB and an empty Redis. The app
    reads DATABASE_URL and REDIS_URL from the environment, as in production."""
    server_url, template = template_db
    database = f"kernelboard_test_{secrets.token_hex(4)}"
    _execute_sql(server_url, f"CREATE DATABASE {database} TEMPLATE {template}")
    redis.from_url(redis_url).flushdb()
    monkeypatch.setenv("DATABASE_URL", _with_database(server_url, database))
    monkeypatch.setenv("REDIS_URL", redis_url)
    monkeypatch.setenv("DISCORD_CLIENT_ID", "test-client-id")
    monkeypatch.setenv("DISCORD_CLIENT_SECRET", "test-client-secret")

    yield create_app({"TESTING": True, "TALISMAN_FORCE_HTTPS": False})

    _execute_sql(server_url, f"DROP DATABASE {database}")


@pytest.fixture
def client(app):
    return app.test_client()


@pytest.fixture(autouse=True)
def app_logs_reach_caplog():
    """configure_logging stops the app's logger ("kernelboard", the parent of every
    kernelboard.* module logger) from propagating to the root, where caplog listens. Let
    records through during tests so assertions about what's logged see them."""
    app_logger = logging.getLogger("kernelboard")
    before = app_logger.propagate
    app_logger.propagate = True
    yield
    app_logger.propagate = before
