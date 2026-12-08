from urllib.parse import parse_qsl, urlencode, urlparse, urlunparse

from flask_limiter import Limiter
from flask_login import current_user


def limiter_storage_uri(redis_url: str) -> str:
    """Limiter storage for REDIS_URL. TLS Redis (rediss://) skips cert
    verification unless the URL itself sets ssl_cert_reqs."""
    p = urlparse(redis_url)
    qs = dict(parse_qsl(p.query, keep_blank_values=True))

    if p.scheme == "rediss":
        qs.setdefault("ssl_cert_reqs", "none")

    return urlunparse(p._replace(query=urlencode(qs)))


# This only limits the number of requests per user, not per IP address.
# Storage comes from RATELIMIT_STORAGE_URI, which create_app derives from
# REDIS_URL, so importing this module needs no environment.
limiter = Limiter(
    key_func=lambda: f"user:{current_user.get_id()}",
    strategy="moving-window",
    headers_enabled=True,
    default_limits=[],
)
