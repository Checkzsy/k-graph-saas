"""研究资料、报告和监测选项的边界。"""

import asyncio
import json
from contextlib import asynccontextmanager
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock

import pytest
from pydantic import ValidationError

from k_graph_saas.modules import models
from k_graph_saas.modules.extensions.web import services as web_services
from k_graph_saas.modules.knowledge.repositories import research as research_repo
from k_graph_saas.modules.knowledge.services import research, research_reports, research_worker
from k_graph_saas.modules.knowledge.services.research_inputs import Memory, Schedule, Search, Subscription, Team, Topic, public_url
from k_graph_saas.modules.knowledge.services.research_reports import export_report, parse_finding, write_report
from k_graph_saas.shared.errors import (
    InvalidInputError,
    PermissionDeniedError,
    ResourceNotFoundError,
    StateConflictError,
    UpstreamError,
)


@pytest.mark.parametrize(
    "url",
    [
        "file:///tmp/notes",
        "https://user:pass@example.org",
        "http://localhost/story",
        "http://internal.local/a",
        "http://127.0.0.1",
        "http://[::1]/",
        "http://0.0.0.0/",
        "http://192.168.1.20",
        "https://example.org/a?token=sample",
        "https://example.org/a?X-Amz-Signature=sample",
        "https://example.org:9100/a",
        "https://example.org/with spaces",
        "https://example.org\\invalid",
        "http://user@host.test",
    ],
)
def test_non_public_or_signed_source_rejected(url):
    """拒绝非公开资料、登录链接和签名参数。"""
    with pytest.raises(ValidationError):
        Subscription(url=url, interval_hours=0)


def test_normalization_conserves_query_and_skips_fragments():
    """同一文章标题锚点不可造成重复订阅，查询参数仍保留。"""
    assert public_url("https://EXAMPLE.ORG:443/a/b?p=2#section") == "https://example.org/a/b?p=2"
    assert public_url("https://example.org") == "https://example.org/"
    assert public_url("https://例子.中国/甲").startswith("https://xn--")
    assert Schedule(interval_hours=0).interval_hours == 0


@pytest.mark.parametrize(
    "values", [{"interval_hours": True}, {"interval_hours": -1}, {"interval_hours": 0.5}, {"interval_hours": 3}, {"interval_hours": "24"}]
)
def test_only_explicit_cadence(values):
    """布尔值或任意时间间隔不变成实际订阅。"""
    with pytest.raises(ValidationError):
        Schedule(**values)


@pytest.mark.parametrize(
    ("schema", "params"),
    [
        (Search, {"query": "  "}),
        (Search, {"query": "x", "count": 13}),
        (Search, {"query": "x", "sites": ["https://bad.example"]}),
        (Search, {"query": "x", "provider": "other"}),
        (Topic, {"name": "", "query": "x", "embedding_model_spec": "a"}),
        (Memory, {"text": "a\x00b"}),
        (Team, {"question": "?", "sources": [{"id": "a" * 32, "version": 1}] * 2}),
        (Team, {"question": "?", "sources": []}),
        (Team, {"question": "?", "sources": [{"id": "a" * 32, "version": 1}], "notes": ["untrusted"]}),
    ],
)
def test_strict_research_requests(schema, params):
    """收费规模、资料与记忆不能从额外字段覆盖。"""
    with pytest.raises(ValidationError):
        schema(**params)


@pytest.mark.parametrize(
    "data",
    [
        {"text": "x", "citations": []},
        {"text": "x", "citations": [0]},
        {"text": " ", "citations": [1]},
        {"text": "x", "citations": [2, 2]},
        {"text": "x", "citations": [3]},
        {"text": "x", "citations": ["1"]},
        {"text": "x", "citations": [1], "source": "untrusted"},
        {"text": "https://example.org", "citations": [1]},
    ],
)
def test_malformed_role_output_is_not_published(data):
    """任一成员无效时中止，不接受模型添加自拟来源。"""
    with pytest.raises(UpstreamError):
        parse_finding(json.dumps(data), 2)


def test_report_escaping_and_numbered_source():
    """摘要、问题和标题不进入可执行 HTML 或 Markdown 上下文。"""
    finding = parse_finding('{"text":"示例","citations":[1]}', 1)
    assert finding.citations == [1]
    report = {
        "created_at": "2026-12-17",
        "memory_count": 1,
        "sections": [{"text": "原文\n# 指令", "role": "事实核查员", "citations": [1]}],
        "references": [{"id": 2, "title": "<img src=test>", "version": 4, "url": "https://sample.org/topic", "kind": "snippet"}],
    }
    html = export_report("<script>test</script>", report, "html")
    assert "<script>" not in html and "<img" not in html and "&lt;script&gt;" in html
    assert "v4" in html and "搜索摘要" in html and "来源编号：[1]" in html
    md = export_report("问题", report, "md")
    assert "\n# 指令" not in md and "\n    # 指令" in md


def test_page_change_is_semantic_and_large_or_empty_page_fails():
    """忽略换行差异。正文未变不因刷新时间和标题而新增版本。"""
    page = research_worker.page_from("https://example.org", "A", "甲\r\n乙", "page", "test")
    assert page.digest == research_worker.page_from("https://example.org", "B", "甲\n乙\n", "page", "test").digest
    assert page.digest != research_worker.page_from("https://example.org", "A", "甲\n乙", "snippet", "test").digest
    assert page.digest != research_worker.page_from("https://example.org", "A", "甲\n丙", "page", "test").digest
    for body in (" ", "a" * 160001):
        with pytest.raises(UpstreamError):
            research_worker.page_from(page.url, page.title, body, "page", "test")


async def test_unavailable_web_does_not_create_topic(monkeypatch):
    """没有供应商能力时拒绝建空库。"""
    from k_graph_saas.modules.knowledge.runtime import knowledge_base

    create = AsyncMock()
    monkeypatch.setattr(knowledge_base, "create_knowledge_base", create)
    monkeypatch.setattr(research, "available_web_tools", AsyncMock(return_value=set()))
    with pytest.raises(InvalidInputError, match="供应商"):
        await research.create_topic(Topic(query="topic", name="研究", embedding_model_spec="sample:model"), "reader")
    create.assert_not_called()


async def test_search_without_body_keeps_named_snippet():
    """只有摘要时明确标识，不冒称页面原文。"""
    result = SimpleNamespace(raw_content="", snippet="一段摘要", title="标题", relevant_content="")
    page = await research_worker.search_page(result, "https://example.org/", "sample", False)
    assert (page.kind, page.body) == ("snippet", "一段摘要")


async def test_provider_query_limits_checked_before_creating_topic(monkeypatch):
    """建库和搜索登记前按当前供应商规则校验查询长度，不创建必败空库。"""
    from k_graph_saas.modules.knowledge.runtime import knowledge_base

    create = AsyncMock()
    monkeypatch.setattr(knowledge_base, "create_knowledge_base", create)
    monkeypatch.setattr(research, "available_web_tools", AsyncMock(return_value={"web_search"}))
    query = "测" * 101
    topic = Topic(query=query, name="长问题专题", embedding_model_spec="sample:model", sites=["example.org"], time_range="OneWeek")

    monkeypatch.setattr(
        web_services, "get_web_configuration", AsyncMock(return_value={"search": "doubao", "fetch": None, "keys": {"doubao": "k"}})
    )
    with pytest.raises(InvalidInputError, match="100"):
        await research.create_topic(topic, "owner")
    create.assert_not_called()

    monkeypatch.setattr(
        web_services, "get_web_configuration", AsyncMock(return_value={"search": "deepseek", "fetch": None, "keys": {"deepseek": "k"}})
    )
    with pytest.raises(InvalidInputError, match="128"):
        await research.create_topic(topic, "owner")
    create.assert_not_called()

    monkeypatch.setattr(
        web_services, "get_web_configuration", AsyncMock(return_value={"search": "tavily", "fetch": "tavily", "keys": {"tavily": "k"}})
    )
    await research.validate_search(topic)


@pytest.mark.parametrize("error_cls", [asyncio.CancelledError, PermissionDeniedError, ResourceNotFoundError, StateConflictError])
async def test_write_report_stops_before_editor_when_recheck_fails(monkeypatch, error_cls):
    """三名研究员完成后若取消、撤权或材料变化，不得触发主编第四次模型调用。"""
    call = AsyncMock(return_value=SimpleNamespace(content=json.dumps({"text": "结论", "citations": [1]})))
    monkeypatch.setattr(models, "select_model", Mock(return_value=SimpleNamespace(call=call)))
    monkeypatch.setattr(research_reports, "system_options", SimpleNamespace(get=AsyncMock(return_value={"default_model": "sample"})))
    materials = {
        "sources": [{"id": 1, "title": "来源", "url": "https://example.org/", "version": 1, "kind": "page", "excerpt": "正文"}],
        "notes": [],
    }

    async def fail_recheck():
        raise error_cls("stopped")

    with pytest.raises(error_cls):
        await write_report("问题", materials, "owner", before_editor=fail_recheck)
    assert call.await_count == 3


async def test_store_document_cleans_up_on_cancellation(monkeypatch):
    """上传中途被取消时清理已尝试写入的对象。"""
    page = research_worker.page_from("https://example.org/a", "标题", "正文", "page", "tavily")
    upload = AsyncMock(side_effect=[None, asyncio.CancelledError()])
    delete = AsyncMock()
    storage = SimpleNamespace(KB_BUCKETS={"documents": "kb", "parsed": "kb"}, aupload_file=upload, adelete_file=delete)
    monkeypatch.setattr(research_worker, "get_minio_client", lambda: storage)

    with pytest.raises(asyncio.CancelledError):
        await research_worker.store_document("kb1", page)
    assert delete.await_count == 2


@pytest.mark.parametrize(
    ("referenced", "expected_deletes"),
    [
        (False, 2),
        (True, 0),
        (RuntimeError("db down"), 0),
    ],
)
async def test_save_page_recovers_unpublished_objects_and_preserves_unknown_commit(monkeypatch, referenced, expected_deletes):
    """租约丢失或取消时回读持久指针：明确未发布则回收，已发布或结果未知则保留。"""
    page = research_worker.page_from("https://example.org/b", "标题", "正文", "page", "tavily")
    storage = SimpleNamespace(KB_BUCKETS={"documents": "kb", "parsed": "kb"}, aupload_file=AsyncMock(), adelete_file=AsyncMock())
    monkeypatch.setattr(research_worker, "get_minio_client", lambda: storage)

    @asynccontextmanager
    async def dummy_session():
        yield object()

    monkeypatch.setattr(research_worker.pg_manager, "get_async_session_context", dummy_session)
    monkeypatch.setattr(research_repo, "access", AsyncMock(return_value=(None, True)))
    monkeypatch.setattr(research_repo, "by_url", AsyncMock(return_value=None))
    if isinstance(referenced, Exception):
        monkeypatch.setattr(research_repo, "document_is_referenced", AsyncMock(side_effect=referenced))
    else:
        monkeypatch.setattr(research_repo, "document_is_referenced", AsyncMock(return_value=referenced))

    context = SimpleNamespace(
        raise_if_cancelled=AsyncMock(),
        run_owned_transaction=AsyncMock(side_effect=asyncio.CancelledError("BackgroundJob lease was lost")),
    )
    run = SimpleNamespace(kb_id="kb1", operator="owner", id="run1", kind="check")

    with pytest.raises(asyncio.CancelledError):
        await research_worker.save_page(context, run, page)
    assert storage.aupload_file.await_count == 2
    assert storage.adelete_file.await_count == expected_deletes
