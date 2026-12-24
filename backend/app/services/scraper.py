"""Multi-mode web scraper and crawler with Playwright + BeautifulSoup4 fallback.

Supports single-page scraping and bounded same-domain crawling respecting
robots.txt, SSRF validation, boilerplate stripping, Markdown extraction,
and URL/content deduplication.
"""

from __future__ import annotations

import asyncio
import logging
import re
from collections import deque
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field
from typing import Optional
from urllib.parse import urljoin, urlparse
from urllib.robotparser import RobotFileParser

import httpx
from bs4 import BeautifulSoup, Comment, Tag
from markdownify import markdownify as md

from app.config import Settings
from app.utils.security import UnsafeURLError, validate_url_for_ssrf
from app.utils.text_hash import (
    content_sha256,
    extract_domain,
    is_html_crawlable_url,
    is_same_domain,
    normalize_url,
)

logger = logging.getLogger(__name__)

_NOISE_TAGS = [
    "script", "style", "noscript", "svg", "canvas", "iframe",
    "object", "embed", "template", "form", "button", "input",
    "select", "textarea",
]
_STRUCTURAL_NOISE_TAGS = ["nav", "footer", "aside"]
_NOISE_ATTR_PATTERN = re.compile(
    r"(cookie|consent|gdpr|onetrust|cybot|banner|popup|modal|advert|adsense|"
    r"ad-slot|ad-container|sponsored|newsletter|subscribe|social-share|share-bar|"
    r"breadcrumb|sidebar|menu-bar|navbar|topbar|site-footer|site-header|"
    r"skip-link|back-to-top|toc-widget|chat-widget|intercom|drift)",
    re.IGNORECASE,
)


@dataclass
class ScrapedPage:
    url: str
    title: str
    description: str
    markdown: str
    content_hash: str
    links: list[str] = field(default_factory=list)
    depth: int = 0
    used_playwright: bool = False


@dataclass
class ScrapeStats:
    pages_discovered: int = 0
    pages_scraped: int = 0
    pages_skipped_duplicates: int = 0
    pages_failed: int = 0
    errors: list[str] = field(default_factory=list)


ProgressCallback = Callable[[str, int, int], Awaitable[None]]


def _extract_meta_description(soup: BeautifulSoup) -> str:
    meta = soup.find("meta", attrs={"name": re.compile("^description$", re.I)})
    if meta and meta.get("content"):
        return str(meta["content"]).strip()[:400]
    og = soup.find("meta", attrs={"property": "og:description"})
    if og and og.get("content"):
        return str(og["content"]).strip()[:400]
    return ""


def _extract_title(soup: BeautifulSoup, fallback_url: str) -> str:
    og_title = soup.find("meta", attrs={"property": "og:title"})
    if og_title and og_title.get("content"):
        t = str(og_title["content"]).strip()
        if t:
            return t[:180]
    if soup.title and soup.title.string:
        t = soup.title.string.strip()
        if t:
            return t[:180]
    h1 = soup.find("h1")
    if h1:
        t = h1.get_text(" ", strip=True)
        if t:
            return t[:180]
    return urlparse(fallback_url).netloc or fallback_url


def _extract_links(soup: BeautifulSoup, base_url: str, root_domain: str) -> list[str]:
    links: list[str] = []
    seen: set[str] = set()
    for anchor in soup.find_all("a", href=True):
        href = str(anchor["href"]).strip()
        if not href or href.startswith(("#", "mailto:", "tel:", "javascript:", "data:")):
            continue
        absolute = urljoin(base_url, href)
        normalized = normalize_url(absolute)
        if (
            normalized in seen
            or not is_html_crawlable_url(normalized)
            or not is_same_domain(normalized, root_domain)
        ):
            continue
        seen.add(normalized)
        links.append(normalized)
    return links


def _clean_html_to_markdown(html: str, page_url: str, root_domain: str) -> tuple[str, str, str, list[str]]:
    """Strip boilerplate/ads/cookies and convert primary content to clean Markdown."""
    soup = BeautifulSoup(html, "lxml")

    title = _extract_title(soup, page_url)
    description = _extract_meta_description(soup)
    # Extract links before pruning navs? Skip nav/footer spam links? Actually keeping
    # main + nav links before pruning helps full-site discovery of docs/pricing pages!
    links = _extract_links(soup, page_url, root_domain)

    # Remove HTML comments
    for comment in soup.find_all(string=lambda text: isinstance(text, Comment)):
        comment.extract()

    # Remove definitely non-content tags
    for tag_name in _NOISE_TAGS:
        for el in soup.find_all(tag_name):
            el.decompose()

    # Remove structural boilerplate tags
    for tag_name in _STRUCTURAL_NOISE_TAGS:
        for el in soup.find_all(tag_name):
            el.decompose()

    # Remove outer header only if there is a main/article container to preserve hero titles
    has_main = soup.find("main") is not None or soup.find("article") is not None
    if has_main:
        for header in soup.find_all("header"):
            if header.find_parent("article") is None and header.find_parent("main") is None:
                header.decompose()

    # Remove hidden elements, cookie banners, ads, sidebars, popups
    to_remove: list[Tag] = []
    for el in soup.find_all(True):
        if el.attrs is None:
            continue
        style = str(el.get("style", "")).lower().replace(" ", "")
        if "display:none" in style or "visibility:hidden" in style:
            to_remove.append(el)
            continue
        if el.get("aria-hidden") == "true" or el.has_attr("hidden"):
            to_remove.append(el)
            continue
        role = str(el.get("role", "")).lower()
        if role in ("navigation", "banner", "contentinfo", "complementary", "dialog", "alertdialog"):
            to_remove.append(el)
            continue
        classes = " ".join(el.get("class", [])) if isinstance(el.get("class"), list) else str(el.get("class", ""))
        el_id = str(el.get("id", ""))
        marker = f"{classes} {el_id}"
        if marker.strip() and _NOISE_ATTR_PATTERN.search(marker):
            # Avoid removing the entire body/html/main if a site puts odd class names on it
            if el.name not in ("html", "body", "main", "article"):
                to_remove.append(el)

    for el in to_remove:
        if el.parent is not None:
            el.decompose()

    # Prefer semantic main content container when it holds substantial text
    content_root: Tag | BeautifulSoup = soup.body or soup
    main_candidate = soup.find("main") or soup.find("article") or soup.find(attrs={"role": "main"})
    if main_candidate is not None and len(main_candidate.get_text(" ", strip=True)) >= 200:
        content_root = main_candidate

    markdown = md(
        str(content_root),
        heading_style="ATX",
        bullets="-",
        strip=["img", "picture", "figure"],
        newline_style="BACKSLASH",
    )

    # Post-process Markdown for clean readability
    markdown = markdown.replace("\\\n", "\n")
    markdown = re.sub(r"[ \t]+\n", "\n", markdown)
    markdown = re.sub(r"\n{3,}", "\n\n", markdown)
    # Remove empty Markdown links or lonely bullet markers
    markdown = re.sub(r"\[\s*\]\([^)]*\)", "", markdown)
    markdown = re.sub(r"(?m)^-\s*$", "", markdown)
    markdown = re.sub(r"\n{3,}", "\n\n", markdown).strip()

    return title, description, markdown, links


def _looks_like_spa_shell(html: str, extracted_markdown: str) -> bool:
    """Detect client-rendered SPAs that returned an almost-empty static HTML shell."""
    text_len = len(extracted_markdown.strip())
    if text_len >= 450:
        return False
    lower = html.lower()
    spa_markers = (
        'id="root"', 'id="app"', 'id="__next"', 'id="__nuxt"',
        "enable javascript", "requires javascript", "data-reactroot",
        "__next_data__", "ng-app", "window.__initial_state__",
    )
    if any(m in lower for m in spa_markers) and text_len < 450:
        return True
    return text_len < 120


class RobotsChecker:
    """Fetches and caches robots.txt rules for a single origin."""

    def __init__(self, user_agent: str, respect_robots: bool, allow_local: bool) -> None:
        self._user_agent = user_agent
        self._respect = respect_robots
        self._allow_local = allow_local
        self._parser: Optional[RobotFileParser] = None
        self._loaded = False

    async def load(self, root_url: str, client: httpx.AsyncClient) -> None:
        if not self._respect or self._loaded:
            return
        self._loaded = True
        parsed = urlparse(root_url)
        robots_url = f"{parsed.scheme}://{parsed.netloc}/robots.txt"
        try:
            validate_url_for_ssrf(robots_url, allow_local=self._allow_local)
            resp = await client.get(robots_url, timeout=8.0, follow_redirects=False)
            if resp.status_code == 200 and "text" in resp.headers.get("content-type", "").lower():
                parser = RobotFileParser()
                parser.parse(resp.text.splitlines())
                self._parser = parser
                logger.info("Loaded robots.txt from %s", robots_url)
        except Exception as exc:
            logger.debug("robots.txt unavailable for %s: %s", robots_url, exc)

    def can_fetch(self, url: str) -> bool:
        if not self._respect or self._parser is None:
            return True
        try:
            return self._parser.can_fetch(self._user_agent, url)
        except Exception:
            return True


class SiteScraper:
    """Async website scraper using httpx/BeautifulSoup4 with Playwright SPA upgrade."""

    def __init__(self, settings: Settings) -> None:
        self._settings = settings
        self._playwright = None
        self._browser = None
        self._browser_failed = False

    async def _ensure_browser(self):
        if not self._settings.scraper_use_playwright or self._browser_failed:
            return None
        if self._browser is not None:
            return self._browser
        try:
            from playwright.async_api import async_playwright

            self._playwright = await async_playwright().start()
            self._browser = await self._playwright.chromium.launch(
                headless=True,
                args=[
                    "--no-sandbox",
                    "--disable-setuid-sandbox",
                    "--disable-dev-shm-usage",
                    "--disable-gpu",
                ],
            )
            logger.info("Playwright headless Chromium launched for SPA rendering.")
            return self._browser
        except Exception as exc:
            self._browser_failed = True
            logger.warning(
                "Playwright unavailable; falling back to httpx + BeautifulSoup4 (%s).",
                exc,
            )
            return None

    async def close(self) -> None:
        if self._browser is not None:
            try:
                await self._browser.close()
            except Exception:
                pass
            self._browser = None
        if self._playwright is not None:
            try:
                await self._playwright.stop()
            except Exception:
                pass
            self._playwright = None

    async def _fetch_static_html(
        self,
        url: str,
        client: httpx.AsyncClient,
    ) -> tuple[str, str]:
        """Fetch HTML with manual redirect validation to prevent SSRF via redirects."""
        current_url = url
        max_redirects = 5

        for _ in range(max_redirects + 1):
            validate_url_for_ssrf(current_url, allow_local=self._settings.ssrf_allow_local)
            resp = await client.get(current_url, follow_redirects=False)

            if resp.status_code in (301, 302, 303, 307, 308):
                location = resp.headers.get("location")
                if not location:
                    raise RuntimeError(f"Redirect response ({resp.status_code}) missing Location header.")
                current_url = urljoin(current_url, location)
                continue

            if resp.status_code >= 400:
                raise RuntimeError(f"HTTP {resp.status_code} while fetching {current_url}")

            ctype = resp.headers.get("content-type", "").lower()
            if ctype and "html" not in ctype and "text/plain" not in ctype and "xhtml" not in ctype:
                raise RuntimeError(f"Skipping non-HTML content-type: {ctype}")

            return resp.text, str(resp.url)

        raise RuntimeError(f"Too many redirects while fetching {url}")

    async def _fetch_playwright_html(self, url: str) -> tuple[str, str]:
        browser = await self._ensure_browser()
        if browser is None:
            raise RuntimeError("Playwright browser not available.")

        context = await browser.new_context(
            user_agent=self._settings.scraper_user_agent,
            viewport={"width": 1280, "height": 800},
            java_script_enabled=True,
        )
        page = await context.new_page()
        timeout_ms = self._settings.scraper_timeout_seconds * 1000

        async def _route_interceptor(route):
            req_url = route.request.url
            # Block heavy non-text assets for speed
            if route.request.resource_type in ("image", "media", "font"):
                await route.abort()
                return
            # Block SSRF attempts inside rendered pages
            if req_url.startswith(("http://", "https://")):
                try:
                    validate_url_for_ssrf(req_url, allow_local=self._settings.ssrf_allow_local)
                except UnsafeURLError:
                    await route.abort()
                    return
            await route.continue_()

        try:
            await page.route("**/*", _route_interceptor)
            await page.goto(url, wait_until="networkidle", timeout=timeout_ms)
            # Brief settle delay for late client-side hydration
            await page.wait_for_timeout(400)
            html = await page.content()
            final_url = page.url
            return html, final_url
        except Exception:
            # Retry with domcontentloaded if networkidle timed out on busy analytics pages
            await page.goto(url, wait_until="domcontentloaded", timeout=timeout_ms)
            await page.wait_for_timeout(1200)
            html = await page.content()
            final_url = page.url
            return html, final_url
        finally:
            await context.close()

    async def scrape_single(
        self,
        url: str,
        *,
        root_domain: str,
        depth: int,
        client: httpx.AsyncClient,
    ) -> ScrapedPage:
        html = ""
        final_url = url
        used_playwright = False

        static_error: Optional[Exception] = None
        try:
            html, final_url = await self._fetch_static_html(url, client)
        except UnsafeURLError:
            raise
        except Exception as exc:
            static_error = exc

        if html:
            title, description, markdown, links = _clean_html_to_markdown(
                html, final_url, root_domain
            )
            if not _looks_like_spa_shell(html, markdown):
                return ScrapedPage(
                    url=normalize_url(final_url),
                    title=title,
                    description=description,
                    markdown=markdown,
                    content_hash=content_sha256(markdown),
                    links=links,
                    depth=depth,
                    used_playwright=False,
                )

        # Upgrade to Playwright for JS-rendered SPAs or blocked static requests
        if self._settings.scraper_use_playwright and not self._browser_failed:
            try:
                pw_html, pw_url = await self._fetch_playwright_html(url)
                validate_url_for_ssrf(pw_url, allow_local=self._settings.ssrf_allow_local)
                title, description, markdown, links = _clean_html_to_markdown(
                    pw_html, pw_url, root_domain
                )
                used_playwright = True
                return ScrapedPage(
                    url=normalize_url(pw_url),
                    title=title,
                    description=description,
                    markdown=markdown,
                    content_hash=content_sha256(markdown),
                    links=links,
                    depth=depth,
                    used_playwright=used_playwright,
                )
            except UnsafeURLError:
                raise
            except Exception as pw_exc:
                if html:
                    # Fall back to whatever static markdown we managed to extract
                    title, description, markdown, links = _clean_html_to_markdown(
                        html, final_url, root_domain
                    )
                    return ScrapedPage(
                        url=normalize_url(final_url),
                        title=title,
                        description=description,
                        markdown=markdown,
                        content_hash=content_sha256(markdown),
                        links=links,
                        depth=depth,
                        used_playwright=False,
                    )
                raise RuntimeError(
                    f"Failed to scrape {url}: static={static_error}; playwright={pw_exc}"
                ) from pw_exc

        if html:
            title, description, markdown, links = _clean_html_to_markdown(
                html, final_url, root_domain
            )
            return ScrapedPage(
                url=normalize_url(final_url),
                title=title,
                description=description,
                markdown=markdown,
                content_hash=content_sha256(markdown),
                links=links,
                depth=depth,
                used_playwright=False,
            )

        raise RuntimeError(f"Failed to fetch {url}: {static_error}")

    async def crawl(
        self,
        start_url: str,
        *,
        mode: str = "crawl",
        max_pages: int = 15,
        max_depth: int = 2,
        on_progress: Optional[ProgressCallback] = None,
    ) -> tuple[list[ScrapedPage], ScrapeStats]:
        """Crawl a single page or bounded same-domain site."""
        validate_url_for_ssrf(start_url, allow_local=self._settings.ssrf_allow_local)
        normalized_start = normalize_url(start_url)
        root_domain = extract_domain(normalized_start)

        effective_max_pages = 1 if mode == "single" else max(1, max_pages)
        effective_max_depth = 0 if mode == "single" else max(0, max_depth)

        stats = ScrapeStats(pages_discovered=1)
        pages: list[ScrapedPage] = []
        visited_urls: set[str] = {normalized_start}
        seen_hashes: set[str] = set()
        queue: deque[tuple[str, int]] = deque([(normalized_start, 0)])

        headers = {
            "User-Agent": self._settings.scraper_user_agent,
            "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
            "Accept-Language": "en-US,en;q=0.9",
        }
        timeout = httpx.Timeout(
            timeout=self._settings.scraper_timeout_seconds,
            connect=10.0,
        )
        robots = RobotsChecker(
            user_agent=self._settings.scraper_user_agent,
            respect_robots=self._settings.scraper_respect_robots,
            allow_local=self._settings.ssrf_allow_local,
        )

        try:
            async with httpx.AsyncClient(headers=headers, timeout=timeout) as client:
                await robots.load(normalized_start, client)

                while queue and len(pages) < effective_max_pages:
                    current_url, depth = queue.popleft()

                    if depth > 0 and not robots.can_fetch(current_url):
                        logger.info("Skipping URL disallowed by robots.txt: %s", current_url)
                        continue

                    if on_progress is not None:
                        await on_progress(current_url, len(visited_urls), len(pages))

                    try:
                        page = await self.scrape_single(
                            current_url,
                            root_domain=root_domain,
                            depth=depth,
                            client=client,
                        )
                    except UnsafeURLError as exc:
                        stats.pages_failed += 1
                        stats.errors.append(f"{current_url}: {exc}")
                        if depth == 0:
                            raise
                        continue
                    except Exception as exc:
                        stats.pages_failed += 1
                        stats.errors.append(f"{current_url}: {exc}")
                        logger.warning("Scrape failed for %s: %s", current_url, exc)
                        continue

                    if len(page.markdown.strip()) < 40:
                        stats.errors.append(f"{current_url}: extracted text was empty.")
                        continue

                    # Track redirected URL to avoid re-scraping
                    visited_urls.add(page.url)

                    if page.content_hash in seen_hashes:
                        stats.pages_skipped_duplicates += 1
                        continue
                    seen_hashes.add(page.content_hash)

                    pages.append(page)
                    stats.pages_scraped = len(pages)

                    # Enqueue newly discovered same-domain links
                    if depth < effective_max_depth and len(pages) < effective_max_pages:
                        for link in page.links:
                            if link in visited_urls:
                                continue
                            if len(visited_urls) >= effective_max_pages * 3:
                                break
                            visited_urls.add(link)
                            queue.append((link, depth + 1))

                    stats.pages_discovered = len(visited_urls)

                    if on_progress is not None:
                        await on_progress(page.url, stats.pages_discovered, stats.pages_scraped)

                    # Polite delay between requests
                    if queue and len(pages) < effective_max_pages:
                        await asyncio.sleep(0.25)
        finally:
            await self.close()

        return pages, stats
