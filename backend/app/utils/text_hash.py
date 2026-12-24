"""URL normalization and content hashing utilities for deduplication."""

from __future__ import annotations

import hashlib
import re
from urllib.parse import parse_qsl, urlencode, urlparse, urlunparse

_TRACKING_PARAM_PREFIXES = ("utm_", "ga_", "mc_", "fbclid", "gclid", "ref", "source", "_hs")
_IGNORED_EXTENSIONS = (
    ".jpg", ".jpeg", ".png", ".gif", ".webp", ".svg", ".ico", ".bmp", ".tiff",
    ".pdf", ".zip", ".tar", ".gz", ".rar", ".7z",
    ".mp3", ".mp4", ".wav", ".avi", ".mov", ".webm", ".ogg",
    ".css", ".js", ".mjs", ".woff", ".woff2", ".ttf", ".eot",
    ".xml", ".rss", ".atom", ".json", ".csv", ".doc", ".docx", ".xls", ".xlsx", ".ppt", ".pptx",
)


def normalize_url(url: str) -> str:
    """Canonicalize a URL to eliminate duplicate crawl targets."""
    parsed = urlparse(url.strip())
    scheme = parsed.scheme.lower()
    netloc = parsed.netloc.lower()

    # Drop default ports
    if scheme == "http" and netloc.endswith(":80"):
        netloc = netloc[:-3]
    elif scheme == "https" and netloc.endswith(":443"):
        netloc = netloc[:-4]

    # Collapse duplicate slashes and trim trailing slash (except root)
    path = re.sub(r"/{2,}", "/", parsed.path or "/")
    if len(path) > 1 and path.endswith("/"):
        path = path[:-1]

    # Remove common tracking parameters and sort remaining query params
    query_pairs = [
        (k, v)
        for k, v in parse_qsl(parsed.query, keep_blank_values=False)
        if not k.lower().startswith(_TRACKING_PARAM_PREFIXES)
    ]
    query_pairs.sort()
    query = urlencode(query_pairs)

    return urlunparse((scheme, netloc, path, "", query, ""))


def extract_domain(url: str) -> str:
    """Return canonical domain (lowercased, stripping leading www.)."""
    hostname = (urlparse(url).hostname or "").lower().rstrip(".")
    if hostname.startswith("www."):
        return hostname[4:]
    return hostname


def is_same_domain(candidate_url: str, root_domain: str) -> bool:
    """Check whether candidate_url belongs to the same domain as root_domain."""
    return extract_domain(candidate_url) == root_domain


def is_html_crawlable_url(url: str) -> bool:
    """Filter out obvious non-HTML asset URLs."""
    parsed = urlparse(url)
    if parsed.scheme.lower() not in ("http", "https"):
        return False
    lower_path = parsed.path.lower()
    return not lower_path.endswith(_IGNORED_EXTENSIONS)


def content_sha256(text: str) -> str:
    """Compute whitespace-normalized SHA-256 hash for content deduplication."""
    normalized = re.sub(r"\s+", " ", text).strip().lower()
    return hashlib.sha256(normalized.encode("utf-8")).hexdigest()
