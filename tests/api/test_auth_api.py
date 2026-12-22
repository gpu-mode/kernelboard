from unittest.mock import MagicMock, patch
from urllib.parse import parse_qs, urlparse

import pytest

from kernelboard import create_app
from kernelboard.api.auth import _safe_next_url


def test_login(client):
    response = client.get("api/me")
    assert response.status_code == 200


def test_auth_discord(client):
    response = client.get("/api/auth/discord")
    assert response.status_code == 302
    location = response.headers.get("Location")
    assert "https://discord.com/oauth2/authorize" in location
    assert parse_qs(urlparse(location).query)["client_id"] == ["test-client-id"]


def test_auth_already_logged_in(client):
    with client.session_transaction() as s:
        s["_user_id"] = "testuser"

    response = client.get("/api/auth/discord")
    assert response.status_code == 302
    assert response.headers.get("Location") == "/"


@pytest.mark.parametrize("provider", ["unknown_provider", "google", "github"])
def test_auth_unknown_provider(client, provider):
    response = client.get(f"/api/auth/{provider}")
    assert response.status_code == 302
    assert response.headers.get("Location") == "/404"


@pytest.mark.parametrize(
    "env_overrides",
    [
        {"DISCORD_CLIENT_ID": None, "DISCORD_CLIENT_SECRET": None},
        {"DISCORD_CLIENT_ID": None},
        {"DISCORD_CLIENT_ID": ""},
        {"DISCORD_CLIENT_ID": "   "},
        {"DISCORD_CLIENT_SECRET": None},
        {"DISCORD_CLIENT_SECRET": ""},
        {"DISCORD_CLIENT_SECRET": "   "},
    ],
)
def test_missing_credentials_fails_cleanly_through_create_app(
    app, monkeypatch, env_overrides
):
    for var, value in env_overrides.items():
        if value is None:
            monkeypatch.delenv(var, raising=False)
        else:
            monkeypatch.setenv(var, value)

    unconfigured_client = create_app(
        {"TESTING": True, "TALISMAN_FORCE_HTTPS": False}
    ).test_client()

    auth_response = unconfigured_client.get("/api/auth/discord")
    assert auth_response.status_code == 302
    assert_redirect_with_error(
        auth_response,
        "provider_not_configured",
        "Login provider is not configured",
    )

    callback_response = unconfigured_client.get(
        "/api/auth/discord/callback?state=123&code=456"
    )
    assert callback_response.status_code == 302
    assert_redirect_with_error(
        callback_response,
        "provider_not_configured",
        "Login provider is not configured",
    )


def test_callback_already_logged_in(client):
    with client.session_transaction() as s:
        s["_user_id"] = "testuser"

    response = client.get("/api/auth/discord/callback")
    assert response.status_code == 302
    assert response.headers.get("Location") == "/"


@pytest.mark.parametrize("provider", ["unknown_provider", "google", "github"])
def test_callback_unknown_provider(client, provider):
    response = client.get(f"/api/auth/{provider}/callback")
    location = response.headers.get("Location")
    assert "/login?error=invalid_provider" in location


def test_callback_mismatched_state(client):
    with client.session_transaction() as s:
        s["oauth2_state"] = "123"
    response = client.get("/api/auth/discord/callback?state=456")
    assert_redirect_with_error(response, "invalid_state")


def test_callback_missing_code(client):
    with client.session_transaction() as s:
        s["oauth2_state"] = "123"

    response = client.get(
        "/api/auth/discord/callback?state=123"
    )  # needs code arg

    assert_redirect_with_error(response, "missing_code")


def test_callback_token_request_fails(client):
    with client.session_transaction() as s:
        s["oauth2_state"] = "123"

    mock_response = MagicMock()
    mock_response.status_code = 401

    with patch(
        "kernelboard.api.auth.requests.post", return_value=mock_response
    ):
        response = client.get("/api/auth/discord/callback?state=123&code=456")
        assert_redirect_with_error(response, "token_error")


def test_callback_token_response_does_not_contain_access_token(client):
    with client.session_transaction() as s:
        s["oauth2_state"] = "123"

    mock_response = MagicMock()
    mock_response.status_code = 200
    mock_response.json.return_value = {
        "token_type": "Bearer",
        "expires_in": 3600,
        # 'access_token': 'token1',
        "refresh_token": "token2",
        "scope": "identity",
    }
    with patch(
        "kernelboard.api.auth.requests.post", return_value=mock_response
    ):
        response = client.get("/api/auth/discord/callback?state=123&code=456")
        assert_redirect_with_error(response, "token_error")


def test_callback_userinfo_response_fails(client):
    with client.session_transaction() as s:
        s["oauth2_state"] = "123"

    token_response = MagicMock()
    token_response.status_code = 200
    token_response.json.return_value = {
        "token_type": "Bearer",
        "expires_in": 3600,
        "access_token": "token1",
        "refresh_token": "token2",
        "scope": "identity",
    }

    with patch(
        "kernelboard.api.auth.requests.post", return_value=token_response
    ):
        userinfo_response = MagicMock()
        userinfo_response.status_code = 401

        with patch(
            "kernelboard.api.auth.requests.get", return_value=userinfo_response
        ):
            response = client.get(
                "/api/auth/discord/callback?state=123&code=456"
            )
            assert_redirect_with_error(response, "response_error")


def test_callback_happy_path(client):
    with client.session_transaction() as s:
        s["oauth2_state"] = "123"

    token_response = MagicMock()
    token_response.status_code = 200
    token_response.json.return_value = {
        "token_type": "Bearer",
        "expires_in": 3600,
        "access_token": "token1",
        "refresh_token": "token2",
        "scope": "identity",
    }

    with patch(
        "kernelboard.api.auth.requests.post", return_value=token_response
    ):
        userinfo_response = MagicMock()
        userinfo_response.status_code = 200
        userinfo_response.json.return_value = {"id": "789"}

        with patch(
            "kernelboard.api.auth.requests.get", return_value=userinfo_response
        ):
            response = client.get(
                "api/auth/discord/callback?state=123&code=456"
            )
            assert response.status_code == 302
            assert response.headers.get("Location") == "/"


def test_logout(client):
    response = client.get("api/logout")
    assert response.status_code == 200


def assert_redirect_with_error(
    response, expected_error: str, expected_message: str | None = None
):
    """
    Assert that a response redirected to /login with given error and optional message.
    """
    location = response.headers.get("Location")
    assert location, "Response has no Location header"

    parsed = urlparse(location)
    qs = parse_qs(parsed.query)

    # path check
    assert parsed.path == "/login"

    # error code check
    assert qs.get("error") == [expected_error]

    # message check (optional)
    if expected_message is not None:
        assert qs.get("message") == [expected_message]


@pytest.mark.parametrize(
    "raw, expected",
    [
        ("/leaderboard/42", "/leaderboard/42"),
        ("/leaderboard/42?tab=submission#top", "/leaderboard/42?tab=submission#top"),
        (None, None),
        ("", None),
        ("leaderboard/42", None),
        ("https://evil.com", None),
        ("//evil.com", None),
        ("/\\evil.com", None),
        ("\\\\evil.com", None),
        ("/\t/evil.com", None),
        ("/\n/evil.com", None),
        ("javascript:alert(1)", None),
    ],
)
def test_safe_next_url(raw, expected):
    assert _safe_next_url(raw) == expected


def test_auth_drops_offsite_next(client):
    client.get("/api/auth/discord?next=/%5Cevil.com")
    with client.session_transaction() as s:
        assert "oauth2_next" not in s


def test_callback_never_redirects_offsite(client):
    # A session written before validation existed could still hold a hostile URL.
    with client.session_transaction() as s:
        s["oauth2_state"] = "123"
        s["oauth2_next"] = "//evil.com/phish"

    token_response = MagicMock()
    token_response.status_code = 200
    token_response.json.return_value = {"access_token": "token1"}
    userinfo_response = MagicMock()
    userinfo_response.status_code = 200
    userinfo_response.json.return_value = {"id": "789"}

    with patch("kernelboard.api.auth.requests.post", return_value=token_response), patch(
        "kernelboard.api.auth.requests.get", return_value=userinfo_response
    ):
        response = client.get("api/auth/discord/callback?state=123&code=456")
    assert response.status_code == 302
    assert response.headers.get("Location") == "/"


def test_callback_keeps_same_origin_next(client):
    with client.session_transaction() as s:
        s["oauth2_state"] = "123"
    client_next = "/leaderboard/42?tab=submission"
    client.get(f"/api/auth/discord?next={client_next}")

    token_response = MagicMock()
    token_response.status_code = 200
    token_response.json.return_value = {"access_token": "token1"}
    userinfo_response = MagicMock()
    userinfo_response.status_code = 200
    userinfo_response.json.return_value = {"id": "789"}

    with client.session_transaction() as s:
        state = s["oauth2_state"]
    with patch("kernelboard.api.auth.requests.post", return_value=token_response), patch(
        "kernelboard.api.auth.requests.get", return_value=userinfo_response
    ):
        response = client.get(f"api/auth/discord/callback?state={state}&code=456")
    assert response.headers.get("Location") == client_next
