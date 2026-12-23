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
FRONTEND_ROBOTS = Path(__file__).parents[1] / "frontend" / "public" / "robots.txt"
DISCORD_CRAWLER = {"User-Agent": "Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)"}
TWITTER_CRAWLER = {"User-Agent": "Twitterbot/1.0"}


@pytest.fixture
def client(app, tmp_path):
    """A client whose React build is frontend/index.html plus one asset, so
    these tests don't need `npm run build`."""
    build = tmp_path / "app"
    (build / "assets").mkdir(parents=True)
    shutil.copy(FRONTEND_INDEX, build / "index.html")
    shutil.copy(FRONTEND_ROBOTS, build / "robots.txt")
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


def test_robots_txt_is_served_as_plain_text(client):
    response = client.get("/robots.txt", headers=TWITTER_CRAWLER)
    assert response.status_code == 200
    assert response.mimetype == "text/plain"
    assert response.get_data(as_text=True) == "User-agent: *\nAllow: /\n"


def test_crawler_gets_leaderboard_og_tags(client):
    html = client.get("/leaderboard/339", headers=DISCORD_CRAWLER).get_data(as_text=True)
    assert "<title>conv2d | GPU MODE</title>" in html
    assert '<meta property="og:title" content="conv2d | GPU MODE" />' in html
    assert '<meta property="og:url" content="https://www.gpumode.com/leaderboard/339" />' in html
    assert '<meta property="og:image" content="https://www.gpumode.com/og-image.png" />' in html
    assert '<meta name="twitter:image" content="https://www.gpumode.com/og-image.png" />' in html
    assert '<div id="root"></div>' in html


def test_crawler_gets_generic_og_tags_for_unknown_leaderboard(client):
    html = client.get("/leaderboard/1000000", headers=DISCORD_CRAWLER).get_data(as_text=True)
    assert "<title>Leaderboard | GPU MODE</title>" in html


def test_crawler_gets_news_post_og_tags(client):
    html = client.get("/news/triangle-multiplication", headers=DISCORD_CRAWLER).get_data(as_text=True)
    title = "New competition problem: Triangle Multiplicative Update | GPU MODE"
    assert f"<title>{title}</title>" in html
    assert '<meta property="og:url" content="https://www.gpumode.com/news/triangle-multiplication" />' in html


def test_crawler_gets_clean_escaped_microgrants_og_tags(client):
    html = client.get("/news/microgrants", headers=TWITTER_CRAWLER).get_data(as_text=True)
    assert "<title>GPU MODE Microgrant Program | GPU MODE</title>" in html
    assert '<meta property="og:url" content="https://www.gpumode.com/news/microgrants" />' in html
    assert '<meta property="og:image" content="https://www.gpumode.com/og-image.png" />' in html
    assert '<meta name="twitter:url" content="https://www.gpumode.com/news/microgrants" />' in html
    assert '<meta name="twitter:image" content="https://www.gpumode.com/og-image.png" />' in html
    expected_desc = (
        "Merry Christmas everyone. In the old days, you could build a dependency that everyone relied on and "
        "aura farm. That dynamic doesn&#x27;t make much sense an..."
    )
    assert f'<meta name="description" content="{expected_desc}" />' in html
    assert f'<meta property="og:description" content="{expected_desc}" />' in html
    assert f'<meta name="twitter:description" content="{expected_desc}" />' in html


def test_og_tag_injection_strips_markdown_and_escapes_special_chars():
    from kernelboard.og_tags import get_og_tags_for_path, inject_og_tags

    og = get_og_tags_for_path(
        "/news/test-post",
        get_news_item=lambda _slug: {
            "title": 'A "Quoted" & <Tag> \\1',
            "markdown": '## Heading\n\nCheck **[this link](https://example.com)** & "quotes" \\1\n\nMore text.',
        },
    )
    assert og["description"] == 'Heading Check this link & "quotes" \\1 More text.'
    html = inject_og_tags(FRONTEND_INDEX.read_text(), og)
    assert "<title>A &quot;Quoted&quot; &amp; &lt;Tag&gt; \\1 | GPU MODE</title>" in html
    assert (
        '<meta property="og:description" '
        'content="Heading Check this link &amp; &quot;quotes&quot; \\1 More text." />' in html
    )


@pytest.mark.parametrize(
    ("path", "title", "url"),
    [
        ("/", "GPU MODE", "https://www.gpumode.com/"),
        ("/competitions", "Competitions | GPU MODE", "https://www.gpumode.com/competitions"),
        ("/home", "Competitions | GPU MODE", "https://www.gpumode.com/competitions"),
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
