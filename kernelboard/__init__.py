import http
import os

from dotenv import load_dotenv
from flask import Flask, make_response, redirect, request, send_from_directory
from flask_compress import Compress
from flask_login import LoginManager
from flask_session import Session
from flask_talisman import Talisman
from werkzeug.middleware.proxy_fix import ProxyFix

from kernelboard import health
from kernelboard.api import create_api_blueprint
from kernelboard.api.auth import User, providers
from kernelboard.lib import db, env
from kernelboard.lib.logging import configure_logging
from kernelboard.lib.rate_limiter import limiter, limiter_storage_uri
from kernelboard.lib.redis_connection import get_redis_connection
from kernelboard.lib.status_code import http_error
from kernelboard.og_tags import get_og_tags_for_path, inject_og_tags, is_social_crawler


def create_app(test_config=None):
    # Check if we're in development mode:
    is_dev = os.getenv("FLASK_DEBUG") == "1"
    if is_dev:
        load_dotenv()

    env.check_env_vars()

    app = Flask(__name__, instance_relative_config=True)

    # Trust proxy headers (X-Forwarded-For, X-Forwarded-Proto, X-Forwarded-Host)
    # so url_for(_external=True) generates correct OAuth callback URLs behind
    # Northflank's reverse proxy.
    if not is_dev:
        app.wsgi_app = ProxyFix(app.wsgi_app, x_for=1, x_proto=1, x_host=1, x_prefix=1)

    # set logging for flask app
    configure_logging(app)

    app.config.from_mapping(
        SECRET_KEY=os.getenv("SECRET_KEY"),
        DATABASE_URL=os.getenv("DATABASE_URL"),
        REDIS_URL=os.getenv("REDIS_URL"),
        TALISMAN_FORCE_HTTPS=not is_dev,
        SESSION_COOKIE_SECURE=not is_dev,
        SESSION_COOKIE_HTTPONLY=True,
        SESSION_COOKIE_SAMESITE="Lax",
        SESSION_PERMANENT=True,
        PERMANENT_SESSION_LIFETIME=1209600,  # 14 days
        SESSION_TYPE="redis",
        # REDIS_SSL_CERT_REQS can be set to override SSL cert verification
        # for Redis connections (e.g., "none" for self-signed certificates).
        SESSION_REDIS=get_redis_connection(
            cert_reqs=os.getenv("REDIS_SSL_CERT_REQS")
        ),
        OAUTH2_PROVIDERS=providers(),
        # Rate limiting
        RATELIMIT_SWALLOW_ERRORS=True,
    )

    if test_config is not None:
        app.config.from_mapping(test_config)

    # Derived after test_config so tests rate-limit against their own Redis.
    # check_env_vars guarantees REDIS_URL is set.
    app.config["RATELIMIT_STORAGE_URI"] = limiter_storage_uri(app.config["REDIS_URL"])

    # Compress scripts, styles and JSON without adding a response cache.
    app.config["COMPRESS_REGISTER"] = False
    app.config["COMPRESS_STREAMS"] = False
    app.config["COMPRESS_MIMETYPES"] = [
        "text/html", "text/css", "text/xml", "text/javascript",
        "application/json", "application/javascript", "application/xml", "image/svg+xml",
    ]
    compression = Compress(app)

    @app.after_request
    def compress_response(response):
        # Byte ranges refer to the original file, so leave partial downloads alone.
        if response.status_code != 200 or request.headers.get("Range"):
            return response
        if (
            response.direct_passthrough
            and response.mimetype in compression.compress_mimetypes_set
            and response.content_length is not None
            and response.content_length <= 8 * 1024 * 1024
        ):
            # send_file uses a file iterator. Buffer small text assets so gzip
            # works as well as Brotli, while large/streaming downloads stay streamed.
            response.direct_passthrough = False
            response.get_data()
        return compression.after_request(response)

    Session(app)

    login_manager = LoginManager()


    @login_manager.user_loader
    def load_user(user_id):
        return User(user_id) if user_id else None


    @login_manager.unauthorized_handler
    def unauthorized():
        return http_error(
            message="Unauthorized",
            status_code=http.HTTPStatus.UNAUTHORIZED,
        )


    login_manager.init_app(app)

    # Google Analytics (GA4) hosts per Google's CSP guidance: gtag.js from googletagmanager,
    # hits to google-analytics / analytics.google.com. Its config lives in
    # frontend/public/analytics.js so scripts stay file-only (no 'unsafe-inline').
    ga_script = "https://www.googletagmanager.com"
    # www.google.com/g/collect: the property's Google Signals duplicate of each hit.
    ga_hits = (
        "https://*.google-analytics.com https://*.analytics.google.com "
        "https://*.googletagmanager.com https://www.google.com"
    )
    csp = {
        "default-src": ["'self'"],
        "script-src": f"'self' {ga_script}",
        "connect-src": f"'self' {ga_hits}",
        "style-src": ["'self'", "'unsafe-inline'"],  # the frontend sets inline styles
        "img-src": "'self' data: blob: https://cdn.jsdelivr.net https://*.jsdelivr.net "
        f"https://cdn.discordapp.com https://media.discordapp.net {ga_hits}",
        "font-src": ["'self'"],
    }

    Talisman(
        app,
        content_security_policy=csp,
        force_https=app.config.get("TALISMAN_FORCE_HTTPS", True),
    )

    try:
        os.makedirs(app.instance_path)
    except OSError:
        if not os.path.exists(app.instance_path):
            raise

    db.init_app(app)


    # Initialize rate limiter
    limiter.init_app(app)

    app.register_blueprint(health.blueprint)
    app.add_url_rule("/health", endpoint="health")

    if not app.blueprints.get("api"):
        api = create_api_blueprint()
        app.register_blueprint(api)

    # Redirect /v2/* routes to /* for SEO (v2 was removed but Google still indexes it)
    @app.route("/v2/")
    @app.route("/v2/<path:path>")
    def redirect_v2(path=""):

        return redirect(f"/{path}", code=301)

    @app.errorhandler(401)
    def handle_401(_error):
        return redirect("/401")

    @app.errorhandler(404)
    def not_found(_error):
        return redirect("/404")

    @app.errorhandler(500)
    def server_error(_error):
        return redirect("/500")

    # Helper functions for dynamic OG tags
    def get_leaderboard_name(leaderboard_id: int) -> str | None:
        """Fetch leaderboard name by ID for OG tags."""
        try:
            conn = db.get_db_connection()
            with conn.cursor() as cur:
                cur.execute(
                    "SELECT name FROM leaderboard.leaderboard WHERE id = %s",
                    (leaderboard_id,)
                )
                result = cur.fetchone()
                return result[0] if result else None
        except Exception:
            return None

    def get_news_item(slug: str) -> dict | None:
        """Fetch news item by slug/id for OG tags."""
        try:
            import yaml
            news_dir = os.path.join(app.root_path, "static/news")
            for filename in os.listdir(news_dir):
                if filename.endswith(".md"):
                    with open(os.path.join(news_dir, filename), "r") as f:
                        raw = f.read()
                        if raw.startswith("---"):
                            parts = raw.split("---", 2)
                            frontmatter = yaml.safe_load(parts[1])
                            if frontmatter.get("id") == slug:
                                return {
                                    "title": frontmatter.get("title", ""),
                                    "markdown": parts[2].strip()[:200]
                                }
        except Exception:
            pass
        return None

    # Route for serving React frontend from the root path
    # This handles both the base path `/` and any subpath `/<path>`
    @app.route("/", defaults={"path": ""})
    @app.route("/<path:path>")
    def serve_react(path):
        # set the react static binary path
        static_dir = os.path.join(app.static_folder, "app")
        full_path = os.path.join(static_dir, path)

        if path != "" and os.path.exists(full_path):
            return send_from_directory(static_dir, path)

        # For social crawlers, inject dynamic OG tags
        if is_social_crawler():
            try:
                index_path = os.path.join(static_dir, "index.html")
                with open(index_path, "r") as f:
                    html = f.read()

                og = get_og_tags_for_path(path, get_leaderboard_name, get_news_item)
                html = inject_og_tags(html, og)

                response = make_response(html)
                response.headers["Content-Type"] = "text/html"
                response.headers["Cache-Control"] = "no-cache, no-store, must-revalidate"
                return response
            except Exception:
                pass  # Fall back to normal serving

        response = send_from_directory(static_dir, "index.html")
        response.headers["Cache-Control"] = "no-cache, no-store, must-revalidate"
        return response

    return app
