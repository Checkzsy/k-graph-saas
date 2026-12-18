"""RSS / Atom / GitHub Releases 订阅读取与规范化。

仅 read_feed 访问网络；XML 解析显式拒绝 DTD 与实体声明，防止 XXE/实体扩展攻击。
"""

from __future__ import annotations

import json
import re
import xml.etree.ElementTree as ET
from urllib.parse import urlsplit

from k_graph_saas.modules.knowledge.research_types import classify_source_channel as classify_source_channel
from k_graph_saas.modules.knowledge.research_types import parse_memory_category as parse_memory_category
from k_graph_saas.shared.errors import UpstreamError

_DTD_OR_ENTITY_RE = re.compile(r"<!\s*(?:DOCTYPE|ENTITY)\b", re.IGNORECASE)
_HTML_TAG_RE = re.compile(r"<[^>]+>")
_SPACE_RE = re.compile(r"[ \t]+")


def _strip_html(raw: str) -> str:
    text = _HTML_TAG_RE.sub(" ", raw or "")
    text = text.replace("&nbsp;", " ").replace("&amp;", "&").replace("&lt;", "<").replace("&gt;", ">")
    return _SPACE_RE.sub(" ", text).strip()


def _local_name(tag: str) -> str:
    return tag.rsplit("}", 1)[-1].lower() if "}" in tag else tag.lower()


def _child_text(elem: ET.Element, *names: str) -> str:
    for name in names:
        for child in elem:
            if _local_name(child.tag) == name.lower():
                value = child.attrib.get("href") or "".join(child.itertext()).strip()
                if value:
                    return value
    return ""


def normalize_feed_or_release(url: str, title: str, content: str) -> tuple[str, str]:
    """若抓取正文为 RSS 2.0、Atom（含 GitHub Releases .atom）或 GitHub Releases JSON，
    则转换为结构化 Markdown 条目列表，便于逐行 Diff 与实体抽取；否则原样返回。
    """
    stripped = (content or "").lstrip("\ufeff \t\r\n")
    if len(stripped) > 2_000_000:
        return title, content
    if not stripped:
        return title, content

    # GitHub Releases JSON 数组
    if stripped.startswith("[") and urlsplit(url).hostname == "api.github.com":
        parsed = _format_github_releases_json(stripped)
        if parsed:
            return title or "GitHub Releases", parsed

    # RSS 2.0 / Atom XML
    if stripped.startswith("<"):
        if _DTD_OR_ENTITY_RE.search(stripped):
            return title, content
        parsed_feed = _format_xml_feed(stripped)
        if parsed_feed:
            feed_title, md = parsed_feed
            return feed_title or title, md

    return title, content


def _format_github_releases_json(raw: str) -> str | None:
    try:
        data = json.loads(raw)
    except (RecursionError, ValueError):
        return None
    if not isinstance(data, list) or any(not isinstance(item, dict) or "tag_name" not in item for item in data):
        return None

    lines = ["# GitHub Releases Feed", ""]
    for item in data:
        tag = str(item.get("tag_name") or "").strip()
        name = str(item.get("name") or tag or "Release").strip()
        published = str(item.get("published_at") or item.get("created_at") or "").strip()
        link = str(item.get("html_url") or "").strip()
        body = _strip_html(str(item.get("body") or ""))
        header = f"## {name}" + (f" ({tag})" if tag and tag not in name else "")
        lines.append(header)
        meta = " · ".join(part for part in (published, link) if part)
        if meta:
            lines.append(meta)
        if body:
            lines.append(body)
        lines.append("")
    return "\n".join(lines).strip()


def _format_xml_feed(raw: str) -> tuple[str, str] | None:
    try:
        root = ET.fromstring(raw)
    except (ValueError, ET.ParseError):
        return None

    root_name = _local_name(root.tag)
    entries: list[tuple[str, str, str, str]] = []
    feed_title = ""

    if root_name == "rss":
        channel = next((c for c in root if _local_name(c.tag) == "channel"), None)
        if channel is None:
            return None
        feed_title = _child_text(channel, "title")
        for item in channel:
            if _local_name(item.tag) != "item":
                continue
            entries.append(
                (
                    _child_text(item, "title") or "Untitled",
                    _child_text(item, "pubdate", "date"),
                    _child_text(item, "link"),
                    _strip_html(_child_text(item, "encoded", "description", "summary")),
                )
            )
    elif root_name == "feed":
        feed_title = _child_text(root, "title")
        for entry in root:
            if _local_name(entry.tag) != "entry":
                continue
            entries.append(
                (
                    _child_text(entry, "title") or "Untitled",
                    _child_text(entry, "updated", "published"),
                    _child_text(entry, "link"),
                    _strip_html(_child_text(entry, "content", "summary")),
                )
            )
    else:
        return None

    lines = [f"# {feed_title or '订阅源更新'}", ""]
    for item_title, date_str, link, summary in entries:
        lines.append(f"## {item_title}")
        meta = " · ".join(part for part in (date_str, link) if part)
        if meta:
            lines.append(meta)
        if summary:
            lines.append(summary)
        lines.append("")
    return feed_title, "\n".join(lines).strip()


async def read_feed(url: str) -> tuple[str, str]:
    """大多数网页供应商只给 Markdown，原始 XML/JSON 使用已有受限读取器。"""
    from k_graph_saas.modules.knowledge.utils.url_fetcher import fetch_url_content

    try:
        raw, _ = await fetch_url_content(url, max_size=2_000_000, subscription=True)
        text = raw.decode("utf-8-sig").strip()
        if text.startswith("{") and urlsplit(url).hostname == "api.github.com":
            text = "[" + text + "]"
        title, body = normalize_feed_or_release(url, "", text)
        if not body or body == text:
            raise ValueError("invalid feed")
        return title, body
    except (ValueError, RecursionError):
        raise UpstreamError("订阅读取失败，请检查格式、白名单及正文大小") from None
