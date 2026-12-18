"""RSS/Atom/GitHub Releases 解析、来源分层、记忆分类与 Archify 交互故事报告单元测试。"""

from __future__ import annotations

import json

from k_graph_saas.modules.knowledge.services.graph_evidence import PathStep, render_story_html
from k_graph_saas.modules.knowledge.services.research_feeds import (
    classify_source_channel,
    normalize_feed_or_release,
    parse_memory_category,
)


def test_normalize_rss2_and_github_atom_feeds():
    rss = """<?xml version="1.0" encoding="UTF-8"?>
    <rss version="2.0"><channel>
      <title>行业公告源</title>
      <item>
        <title>冷链温控新规发布</title>
        <link>https://example.org/news/1</link>
        <pubDate>Tue, 15 Dec 2026 08:00:00 GMT</pubDate>
        <description>&lt;p&gt;要求 24 小时电子签收留痕。&lt;/p&gt;</description>
      </item>
    </channel></rss>"""
    title, md = normalize_feed_or_release("https://example.org/rss.xml", "", rss)
    assert title == "行业公告源"
    assert "## 冷链温控新规发布" in md
    assert "要求 24 小时电子签收留痕。" in md

    atom = """<?xml version="1.0" encoding="UTF-8"?>
    <feed xmlns="http://www.w3.org/2005/Atom">
      <title>Release notes from deepseek-harness</title>
      <entry>
        <title>v0.3.0-rc.3</title>
        <updated>2026-12-17T08:00:00Z</updated>
        <link href="https://github.com/deepseek-ai/deepseek-harness/releases/tag/v0.3.0-rc.3"/>
        <content>Added Cordis client plugin bundle loader.</content>
      </entry>
    </feed>"""
    atom_title, atom_md = normalize_feed_or_release("https://github.com/deepseek-ai/deepseek-harness/releases.atom", "", atom)
    assert "deepseek-harness" in atom_title
    assert "## v0.3.0-rc.3" in atom_md
    assert "Cordis client plugin" in atom_md


def test_normalize_github_releases_json_and_rejects_xxe_dtd():
    releases = json.dumps(
        [
            {
                "tag_name": "v2.0.0",
                "name": "v2.0.0 3D Graph",
                "published_at": "2026-12-17T00:00:00Z",
                "html_url": "https://github.com/KrisWuli006/k-graph-saas/releases/tag/v2.0.0",
                "body": "<b>Shipped 3D graph</b> and live intelligence dashboard.",
            }
        ]
    )
    title, md = normalize_feed_or_release("https://api.github.com/repos/KrisWuli006/k-graph-saas/releases", "", releases)
    assert title == "GitHub Releases"
    assert "## v2.0.0 3D Graph" in md
    assert "Shipped 3D graph" in md

    xxe = """<!DOCTYPE foo [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><rss><channel><item><title>&xxe;</title></item></channel></rss>"""
    orig_title, orig_body = normalize_feed_or_release("https://example.org/rss.xml", "raw", xxe)
    assert orig_title == "raw"
    assert orig_body == xxe


def test_source_channel_and_memory_category_classification():
    assert classify_source_channel("https://github.com/org/repo/releases.atom") == "official_release"
    assert classify_source_channel("https://www.gov.cn/zhengce/2026.htm") == "official_release"
    assert classify_source_channel("https://x.com/user/status/123") == "community_opinion"
    assert classify_source_channel("https://www.reddit.com/r/LocalLLaMA/comments/1") == "community_opinion"
    assert classify_source_channel("https://github.com/org/repo/discussions/42") == "community_opinion"
    assert classify_source_channel("https://reuters.com/technology/ai-agents") == "news_fact"

    assert parse_memory_category("[已确认事实] 青禾牧场为一供") == ("confirmed_fact", "青禾牧场为一供")
    assert parse_memory_category("[被否定推断] 旧仓库已关停") == ("rejected_inference", "旧仓库已关停")
    assert parse_memory_category("[待验证问题] 核实冷链温度阈值") == ("open_question", "核实冷链温度阈值")
    assert parse_memory_category("[已过期] 2024 旧口径") == ("expired", "2024 旧口径")
    assert parse_memory_category("普通备忘记录") == ("general", "普通备忘记录")


def test_render_story_html_escapes_script_and_html_safely():
    rows = [
        {
            "source_entity_id": "e1",
            "source_name": "青禾牧场</script><script>alert(1)</script>",
            "target_entity_id": "e2",
            "target_name": "滨江店",
            "relation": "DELIVERED_TO",
            "filename": "trace<1>.md",
            "chunk_index": 0,
            "excerpt": "原奶直送 <img src=x onerror=alert(1)>",
            "truncated": False,
        }
    ]
    steps = [PathStep(triple_id="tri_1", chunk_id="chk_1", reverse=False)]
    doc = render_story_html(rows, steps, generated_at="2026-12-17T12:00:00Z")

    assert "<!DOCTYPE html>" in doc
    assert "Content-Security-Policy" in doc
    assert "自动播放" in doc
    assert "打印 / 导出 PDF" in doc
    # Embedded payload must escape `<` so `</script>` cannot terminate the script block
    assert "</script><script>alert(1)</script>" not in doc
    assert "\\u003c/script>" in doc
    assert "&lt;/script&gt;" in doc


def test_all_entries_and_full_release_body_affect_digest():
    """旧的第 25 条、第 600 字和第 30 条截断点均不能吞掉真实变化。"""
    from k_graph_saas.modules.knowledge.services.research_worker import page_from

    url = "https://api.github.com/repos/org/example/releases"
    releases = [{"tag_name": str(i), "body": "a" * 610} for i in range(27)]

    def page(value):
        title, body = normalize_feed_or_release(url, "", json.dumps(value))
        return page_from(url, title, body, "feed", "feed")

    first = page(releases)
    releases[26]["body"] += "后续修正"
    assert page(releases).digest != first.digest and "后续修正" in page(releases).body

    atom = (
        '<a:feed xmlns:a="http://www.w3.org/2005/Atom"><a:title>测试</a:title>'
        + "".join(
            f"<a:entry><a:title>item{i}</a:title><a:summary>短摘要</a:summary><a:content>完整{i}</a:content></a:entry>" for i in range(32)
        )
        + "</a:feed>"
    )
    _, content = normalize_feed_or_release("https://example.org/endpoint", "", atom)
    assert "完整31" in content and "<a:feed" not in content
    title, empty = normalize_feed_or_release("https://example.org/endpoint", "", "<rss><channel><title>空源</title></channel></rss>")
    assert title == "空源" and empty == "# 空源"
