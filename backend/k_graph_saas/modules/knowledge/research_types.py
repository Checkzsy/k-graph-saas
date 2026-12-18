"""研究来源和记忆的展示分类；不根据网址认定内容为真。"""

from typing import Literal
from urllib.parse import urlsplit

SourceChannel = Literal["official_release", "news_fact", "community_opinion", "unverified"]
MemoryCategory = Literal["confirmed_fact", "rejected_inference", "open_question", "expired", "general"]

_COMMUNITY_HOSTS = frozenset(
    {
        "x.com",
        "twitter.com",
        "reddit.com",
        "old.reddit.com",
        "news.ycombinator.com",
        "youtube.com",
        "youtu.be",
        "v2ex.com",
        "zhihu.com",
        "lobste.rs",
        "producthunt.com",
        "discord.com",
        "t.me",
    }
)

MEMORY_TAG_PREFIXES: dict[str, MemoryCategory] = {
    "[已确认事实]": "confirmed_fact",
    "[被否定推断]": "rejected_inference",
    "[待验证问题]": "open_question",
    "[已过期]": "expired",
}


def classify_source_channel(url: str) -> SourceChannel:
    """将来源按站点与路径归类为公告、新闻报道、社区观点或待核实来源。"""
    parsed = urlsplit((url or "").strip())
    host = (parsed.hostname or "").lower().removeprefix("www.")
    path = (parsed.path or "").lower()

    if any(host == dom or host.endswith("." + dom) for dom in _COMMUNITY_HOSTS):
        return "community_opinion"
    if host in {"gov.cn", "gov"} or host.endswith((".gov", ".gov.cn")):
        return "official_release"
    if host in {"github.com", "api.github.com", "gitlab.com"}:
        if "/issues" in path or "/discussions" in path:
            return "community_opinion"
        if "/releases" in path:
            return "official_release"
    if any(host == site or host.endswith("." + site) for site in ("reuters.com", "apnews.com", "bbc.com", "news.cn", "xinhuanet.com")):
        return "news_fact"
    return "unverified"


def parse_memory_category(text: str) -> tuple[MemoryCategory, str]:
    """解析可选结构化记忆前缀，保持纯文本历史记录 100% 兼容。"""
    cleaned = (text or "").strip()
    for prefix, category in MEMORY_TAG_PREFIXES.items():
        if cleaned.startswith(prefix):
            return category, cleaned.removeprefix(prefix).strip()
    return "general", cleaned
