"""Recursive semantic/character Markdown text splitter with token counting."""

from __future__ import annotations

import re
from dataclasses import dataclass

from app.utils.text_hash import content_sha256

try:
    import tiktoken

    _ENCODER = tiktoken.get_encoding("cl100k_base")
except Exception:  # pragma: no cover
    _ENCODER = None

_SEPARATORS = [
    "\n## ",
    "\n### ",
    "\n#### ",
    "\n\n",
    "\n",
    ". ",
    "! ",
    "? ",
    "; ",
    " ",
]


@dataclass
class TextChunk:
    content: str
    chunk_index: int
    token_count: int
    content_hash: str
    source_url: str
    page_title: str


def count_tokens(text: str) -> int:
    if _ENCODER is not None:
        return len(_ENCODER.encode(text, disallowed_special=()))
    # Fast approximate fallback (~4 chars per token in English)
    return max(1, len(text) // 4)


def _split_recursive(text: str, chunk_size: int, separators: list[str]) -> list[str]:
    """Recursively split text into segments <= chunk_size respecting natural boundaries."""
    cleaned = text.strip()
    if not cleaned:
        return []
    if len(cleaned) <= chunk_size:
        return [cleaned]

    chosen_sep = ""
    remaining_seps: list[str] = []
    for i, sep in enumerate(separators):
        if sep in cleaned:
            chosen_sep = sep
            remaining_seps = separators[i + 1 :]
            break

    if not chosen_sep:
        # Hard split as last resort
        return [cleaned[i : i + chunk_size] for i in range(0, len(cleaned), chunk_size)]

    parts = cleaned.split(chosen_sep)
    rebuilt_parts: list[str] = []
    for idx, part in enumerate(parts):
        if idx == 0:
            segment = part
        elif chosen_sep.startswith("\n#"):
            # Keep Markdown heading attached to the content following it
            segment = chosen_sep.lstrip("\n") + part
        elif chosen_sep in (". ", "! ", "? ", "; "):
            # Keep sentence punctuation on the previous segment
            if rebuilt_parts:
                rebuilt_parts[-1] = rebuilt_parts[-1] + chosen_sep.rstrip()
            segment = part
        else:
            segment = part
        if segment.strip():
            rebuilt_parts.append(segment.strip())

    chunks: list[str] = []
    current = ""
    joiner = "\n\n" if chosen_sep in ("\n\n", "\n## ", "\n### ", "\n#### ") else ("\n" if chosen_sep == "\n" else " ")

    for segment in rebuilt_parts:
        if len(segment) > chunk_size:
            if current:
                chunks.append(current.strip())
                current = ""
            chunks.extend(_split_recursive(segment, chunk_size, remaining_seps))
            continue

        candidate = f"{current}{joiner}{segment}".strip() if current else segment
        if len(candidate) <= chunk_size:
            current = candidate
        else:
            if current:
                chunks.append(current.strip())
            current = segment

    if current.strip():
        chunks.append(current.strip())

    return chunks


def _apply_overlap(segments: list[str], chunk_size: int, chunk_overlap: int) -> list[str]:
    """Prepend clean sentence/word tail overlap from previous chunk."""
    if chunk_overlap <= 0 or len(segments) <= 1:
        return segments

    overlapped: list[str] = [segments[0]]
    for i in range(1, len(segments)):
        prev = segments[i - 1]
        curr = segments[i]
        tail = prev[-chunk_overlap:]
        # Snap overlap start to a word/newline boundary for clean semantics
        boundary = max(tail.find("\n"), tail.find(". "))
        if boundary != -1 and boundary < len(tail) - 20:
            tail = tail[boundary + 1 :].strip()
        else:
            space_idx = tail.find(" ")
            if space_idx != -1:
                tail = tail[space_idx + 1 :].strip()

        if tail and len(tail) + len(curr) + 2 <= int(chunk_size * 1.25):
            overlapped.append(f"{tail}\n\n{curr}")
        else:
            overlapped.append(curr)

    return overlapped


def split_markdown_into_chunks(
    markdown: str,
    *,
    source_url: str,
    page_title: str,
    chunk_size: int = 800,
    chunk_overlap: int = 150,
    min_chunk_chars: int = 60,
    start_index: int = 0,
    seen_hashes: set[str] | None = None,
) -> list[TextChunk]:
    """Split a scraped page's Markdown into deduplicated, token-counted chunks."""
    if not markdown or not markdown.strip():
        return []

    normalized_md = re.sub(r"\n{3,}", "\n\n", markdown).strip()
    raw_segments = _split_recursive(normalized_md, chunk_size, _SEPARATORS)
    overlapped = _apply_overlap(raw_segments, chunk_size, chunk_overlap)

    hashes = seen_hashes if seen_hashes is not None else set()
    results: list[TextChunk] = []
    idx = start_index

    for segment in overlapped:
        text = segment.strip()
        if len(text) < min_chunk_chars:
            continue

        h = content_sha256(text)
        if h in hashes:
            continue
        hashes.add(h)

        results.append(
            TextChunk(
                content=text,
                chunk_index=idx,
                token_count=count_tokens(text),
                content_hash=h,
                source_url=source_url,
                page_title=page_title or source_url,
            )
        )
        idx += 1

    return results
