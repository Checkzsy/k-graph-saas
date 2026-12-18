"""研究作业在租约内发布资料；定时和手动任务走同一读取路径。"""

import re
import unicodedata
from dataclasses import dataclass
from urllib.parse import urlsplit
from uuid import uuid4

from k_graph_saas.infrastructure.filesystem import await_io
from k_graph_saas.infrastructure.minio.client import get_minio_client
from k_graph_saas.infrastructure.observability.logging import logger
from k_graph_saas.infrastructure.postgres.manager import pg_manager
from k_graph_saas.modules.background_jobs.dispatch import dispatch_job
from k_graph_saas.modules.extensions.web import services as web
from k_graph_saas.modules.extensions.web.schemas import FetchInput, SearchInput, SearchResult
from k_graph_saas.modules.knowledge.names import normalize_name
from k_graph_saas.modules.knowledge.repositories import research as repo
from k_graph_saas.modules.knowledge.repositories.research_publish import publish
from k_graph_saas.modules.knowledge.services.research_feeds import read_feed
from k_graph_saas.modules.knowledge.services.research_inputs import digest, public_url
from k_graph_saas.modules.knowledge.services.research_reports import write_report
from k_graph_saas.shared.datetime import utc_now
from k_graph_saas.shared.errors import DomainError, PermissionDeniedError, ResourceNotFoundError, StateConflictError, UpstreamError


@dataclass(frozen=True)
class Page:
    """规范化的资料，摘要和全文必须明确区分。"""

    url: str
    title: str
    body: str
    kind: str
    provider: str

    @property
    def url_hash(self):
        """规范网址在库内的去重键。"""
        return digest(self.url)

    @property
    def digest(self):
        """摘要升级为正文也构成版本变化。"""
        return digest(self.kind + "\n" + self.body)


async def run_research(context):
    """worker 在供应商调用前和结果写入时分别复核范围。"""
    run = await authorized_run(context)
    await context.set_progress(5, "已核对专题权限")
    if run.kind == "team":
        materials = await load_packet(run)
        await context.set_progress(20, "三名研究员正在独立核对资料")

        async def verify_before_editor():
            """主编调用前重新核对取消状态、管理权限与绑定资料版本。"""
            await context.raise_if_cancelled()
            await load_packet(run)
            await context.set_progress(75, "研究主编正在汇总结论")

        outcome = await write_report(run.prompt, materials, run.operator, before_editor=verify_before_editor)
    elif run.kind == "check":
        page = await fetch_subscription(run)
        outcome = summarize([await save_page(context, run, page)], 0)
    else:
        outcome = await collect(context, run)

    await context.raise_if_cancelled()
    return {"kb_id": run.kb_id, "processed": outcome.get("published", 0), "outcome": run.kind, "research": outcome}


async def finish_research(session, job_record, result):
    """报告发布、来源终态复核与作业成功在同一事务完成；通用作业不保留报告正文。"""
    run = await repo.get_run(session, job_record.payload["kb_id"], job_record.id)
    await repo.access(session, run.kb_id, run.operator, manage=True, lock=True)
    if run.kind == "team":
        await bound_packet(session, run)
    run.outcome = result.pop("research")


async def fail_research(session, job_record, error):
    """只保存脱敏提示；过时任务不能污染新的订阅状态。"""
    try:
        run = await repo.get_run(session, job_record.payload["kb_id"], job_record.id)
        if run.outcome:
            return
        message = (
            "任务已取消"
            if job_record.cancel_requested
            else {
                "check": "检查未完成，请核对网页抓取配置和当前版本",
                "search": "研究未完成，请检查搜索配置与关键词",
                "team": "报告未生成，请检查模型、权限或资料版本",
            }[run.kind]
        )
        run.outcome = {"summary": message, "failed": True}
        if run.kind == "check" and not job_record.cancel_requested:
            row = await repo.get_source(session, run.kb_id, run.options["source_id"], lock=True)
            if repo.check_options(row) == run.options and (not row.checked_at or row.checked_at <= run.created_at):
                row.last_error = message
    except ResourceNotFoundError:
        return


async def authorized_run(context):
    """不接受来自队列外的查询或用户数据。"""
    await context.raise_if_cancelled()
    async with pg_manager.get_async_session_context() as session:
        run = await repo.get_run(session, context.payload["kb_id"], context.job_id)
        await repo.access(session, run.kb_id, run.operator, manage=True)
        return run


async def load_packet(run):
    """在模型调用前关闭读事务。"""
    async with pg_manager.get_async_session_context() as session:
        await repo.access(session, run.kb_id, run.operator, manage=True)
        return await bound_packet(session, run)


async def bound_packet(session, run):
    """引用锁定在用户明确提交的版本。"""
    opts = run.options
    packet = await repo.team_context(session, run.kb_id, opts["source_ids"], opts["note_ids"])
    if [s["id"] for s in packet["sources"]] != opts["revisions"] or [n["version"] for n in packet["notes"]] != opts["versions"]:
        raise StateConflictError("资料版本已变化")
    return packet


async def fetch_subscription(run):
    """监测必须读取正文。失败不以搜索摘要覆盖历史版本。"""
    async with pg_manager.get_async_session_context() as session:
        source = await repo.get_source(session, run.kb_id, run.options["source_id"])
        if repo.check_options(source) != run.options:
            raise StateConflictError("订阅已变化")
    url = public_url(source.url)
    if source.fetch_kind == "feed":
        title, body = await read_feed(url)
        return page_from(url, title or source.title, body, "feed", "feed")
    result = await web.fetch_web(FetchInput(url=url))
    return page_from(url, result.get("title") or source.title, result["content"], "page", result["provider"])


async def collect(context, run):
    """按提供商顺序去重来源。部分正文不可用时只发布明确标示的摘要。"""
    await context.set_progress(10, "正在搜索公开资料")
    search = await web.search_web(SearchInput(query=run.prompt, include_raw_content=True, **run.options))
    results = search["results"][: run.options["count"]]
    if not results:
        return {"published": 0, "summary": "没有检索到来源，试试其他关键词或时间范围"}
    tools = await web.available_web_tools()
    seen = set()
    outcomes = []
    failed = 0
    for index, raw in enumerate(results, 1):
        await authorized_run(context)
        await context.set_progress(12 + 80 * index / len(results), f"正在整理来源 {index}/{len(results)}")
        try:
            result = SearchResult.model_validate(raw)
            url = public_url(result.url)
            if url in seen:
                continue
            seen.add(url)
            page = await search_page(result, url, search["provider"], "web_fetch" in tools)
            outcomes.append(await save_page(context, run, page))
        except (PermissionDeniedError, ResourceNotFoundError):
            raise
        except (ValueError, DomainError) as exc:
            failed += 1
            logger.warning("研究单项未发布: {}，类型 {}", run.id, type(exc).__name__)
    if not outcomes:
        raise UpstreamError("没有有效的研究材料")
    return summarize(outcomes, failed)


async def search_page(result, url, provider, fetch):
    """有正文时优先全文，摘要不会伪装成网页。"""
    if result.raw_content.strip():
        return page_from(url, result.title, result.raw_content, "page", provider)
    if fetch:
        try:
            full = await web.fetch_web(FetchInput(url=url))
            return page_from(url, full.get("title") or result.title, full["content"], "page", full["provider"])
        except DomainError:
            pass
    return page_from(url, result.title, result.relevant_content or result.snippet, "snippet", provider)


def page_from(url, title, content, kind, provider):
    """保留段落与语义空格，拒绝空白或超大快照。"""
    text = (content or "").replace("\x00", "").replace("\r\n", "\n").replace("\r", "\n").strip()
    if not text or len(text) > 160000:
        raise UpstreamError("资料为空或超过 16 万字符")
    clean_title = " ".join((title or "").replace("\x00", "").split())[:400] or urlsplit(url).hostname
    return Page(url, clean_title, text, kind, provider)


def summarize(results, failed):
    """只统计已落库的成果，区分跳过、失败与无变化。"""
    published = results.count("published")
    unchanged = results.count("unchanged")
    skipped = len(results) - published - unchanged
    return {
        "published": published,
        "unchanged": unchanged,
        "skipped": skipped,
        "failed_count": failed,
        "summary": f"新增或更新 {published} · 无变化 {unchanged} · 跳过 {skipped} · 失败 {failed}",
    }


async def save_page(context, run, page):
    """未变化不写对象。发布时再做最终去重，避免并发产生重复文件。"""
    await context.raise_if_cancelled()
    async with pg_manager.get_async_session_context() as session:
        await repo.access(session, run.kb_id, run.operator, manage=True)
        existing = await repo.by_url(session, run.kb_id, page.url_hash)
        unchanged = existing and existing.digest == page.digest
    doc = None if unchanged else await store_document(run.kb_id, page)
    result = None
    committed = False

    async def commit(session, job):
        """文件、版本与索引意图同时提交。"""
        nonlocal result
        if job.cancel_requested:
            raise StateConflictError("研究已取消")
        result = await publish(session, run, page, doc)

    try:
        await context.run_owned_transaction(commit)
        committed = True
    finally:
        if doc:
            if committed:
                published = bool(result and result[0] == "published")
            else:
                try:
                    # 发布事务可能已提交但返回时失去租约或取消；对象回收依据持久指针。
                    published = await await_io(repo.document_is_referenced(run.kb_id, doc["id"]))
                except Exception as exc:
                    logger.warning(
                        "无法确认研究资料发布事实，保留暂存对象: kb={} file={} error={}",
                        run.kb_id,
                        doc["id"],
                        type(exc).__name__,
                    )
                    published = True
            if not published:
                await discard(doc["keys"])
    state, index_job = result
    if index_job:
        await dispatch_job(index_job)
    return state


async def store_document(kb_id, page):
    """生成 Markdown 原件与独立解析副本；抓到的文本不作为 HTML、图片或链接执行。"""
    file_id = "file_" + uuid4().hex
    title = "".join("-" if c in "/\\" or unicodedata.category(c) == "Cc" else c for c in page.title[:95])
    name = normalize_name(f"{title} · {page.url_hash[:8]}.md".strip())
    category = {"page": "网页正文", "snippet": "搜索摘要", "feed": "订阅条目"}[page.kind]
    header = f"# {escape_text(page.title)}\n\n{category} · {utc_now().date().isoformat()}"
    content = f"{header}\n\n来源：{escape_text(page.url)}\n\n{escape_text(page.body)}\n"
    data = content.encode()
    client = get_minio_client()
    keys = [
        (client.KB_BUCKETS["documents"], f"{kb_id}/original/{file_id}/source.md"),
        (client.KB_BUCKETS["parsed"], f"{kb_id}/parsed/{file_id}/research/source.md"),
    ]
    attempted = []
    try:
        for bucket, key in keys:
            attempted.append((bucket, key))
            await await_io(client.aupload_file(bucket, key, data, content_type="text/markdown"))
    except BaseException:
        await discard(attempted)
        raise
    return {
        "id": file_id,
        "name": name,
        "size": len(data),
        "digest": digest(content),
        "keys": keys,
        "original": "minio://" + "/".join(keys[0]),
        "parsed": "minio://" + "/".join(keys[1]),
    }


def escape_text(value):
    """转义可能变成嵌入内容的标记，保持普通文字可检索。"""
    return re.sub(r"([\\\[\]<>!])", r"\\\1", value)


async def discard(keys):
    """只清理本次操作独占且明确未发布的对象。"""
    client = get_minio_client()
    for bucket, key in keys:
        try:
            await await_io(client.adelete_file(bucket, key))
        except Exception as exc:
            logger.warning("未发布研究资料清理失败：{}", type(exc).__name__)
