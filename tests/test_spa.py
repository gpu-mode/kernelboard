"""
Page routes are served by the React app: Flask returns its index.html for
any path that isn't an API route or a build asset, and React routes on the
client. Social crawlers don't run JS, so they get the same HTML with Open
Graph tags rewritten for the page.
"""

import shutil
from pathlib import Path

import pytest

FRONTEND_INDEX = Path(__file__).parents[1] / "frontend" / "index.html"
DISCORD_CRAWLER = {"User-Agent": "Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)"}


@pytest.fixture
def client(app, tmp_path):
    """A client whose React build is frontend/index.html plus one asset, so
    these tests don't need `npm run build`."""
    build = tmp_path / "app"
    (build / "assets").mkdir(parents=True)
    shutil.copy(FRONTEND_INDEX, build / "index.html")
    (build / "assets" / "main.js").write_text("console.log('spa')")
    app.static_folder = str(tmp_path)
    return app.test_client()


@pytest.mark.parametrize(
    "path", ["/", "/competitions", "/home", "/leaderboard/339", "/leaderboard/1000000", "/news", "/news/some-post"]
)
def test_pages_serve_the_spa(client, path):
    response = client.get(path)
    assert response.status_code == 200
    assert b'<div id="root"></div>' in response.data
    assert b"<title>GPU MODE</title>" in response.data
    assert response.headers["Cache-Control"] == "no-cache, no-store, must-revalidate"


def test_build_assets_are_served(client):
    response = client.get("/assets/main.js")
    assert response.status_code == 200
    assert response.data == b"console.log('spa')"


@pytest.mark.parametrize(("path", "location"), [("/v2/", "/"), ("/v2/leaderboard/339", "/leaderboard/339")])
def test_old_v2_urls_redirect_permanently(client, path, location):
    response = client.get(path)
    assert response.status_code == 301
    assert response.headers["Location"] == location


def test_crawler_gets_leaderboard_og_tags(client):
    html = client.get("/leaderboard/339", headers=DISCORD_CRAWLER).get_data(as_text=True)
    assert "<title>conv2d | GPU MODE</title>" in html
    assert '<meta property="og:title" content="conv2d | GPU MODE" />' in html
    assert '<meta property="og:url" content="https://gpumode.com/leaderboard/339" />' in html
    assert '<div id="root"></div>' in html


def test_crawler_gets_generic_og_tags_for_unknown_leaderboard(client):
    html = client.get("/leaderboard/1000000", headers=DISCORD_CRAWLER).get_data(as_text=True)
    assert "<title>Leaderboard | GPU MODE</title>" in html


def test_crawler_gets_news_post_og_tags(client):
    html = client.get("/news/triangle-multiplication", headers=DISCORD_CRAWLER).get_data(as_text=True)
    title = "New competition problem: Triangle Multiplicative Update | GPU MODE"
    assert f"<title>{title}</title>" in html
    assert '<meta property="og:url" content="https://gpumode.com/news/triangle-multiplication" />' in html


@pytest.mark.parametrize(
    ("path", "title", "url"),
    [
        ("/", "GPU MODE", "https://gpumode.com/"),
        ("/competitions", "Competitions | GPU MODE", "https://gpumode.com/competitions"),
        ("/home", "Competitions | GPU MODE", "https://gpumode.com/competitions"),
    ],
)
def test_crawler_gets_home_and_competitions_og_tags(client, path, title, url):
    html = client.get(path, headers=DISCORD_CRAWLER).get_data(as_text=True)
    assert f"<title>{title}</title>" in html
    assert f'<meta property="og:url" content="{url}" />' in html


def _csp(client) -> dict[str, list[str]]:
    header = client.get("/").headers["Content-Security-Policy"]
    directives = {}
    for part in header.split(";"):
        name, *values = part.split()
        directives[name] = values
    return directives


def test_csp_lets_google_analytics_run_without_inline_scripts(client):
    csp = _csp(client)
    # gtag.js loads from googletagmanager; its config is a same-origin file.
    assert csp["script-src"] == ["'self'", "https://www.googletagmanager.com"]
    assert "'unsafe-inline'" not in csp["script-src"]
    # Hits go to google-analytics / analytics.google.com (fetch, beacon or pixel).
    for host in ("https://*.google-analytics.com", "https://*.analytics.google.com", "https://www.google.com"):
        assert host in csp["connect-src"]
        assert host in csp["img-src"]


def test_index_loads_the_analytics_config_as_a_file(client):
    html = client.get("/").get_data(as_text=True)
    assert 'src="/analytics.js"' in html
    assert "gtag(" not in html  # no inline GA code for the CSP to refuse
