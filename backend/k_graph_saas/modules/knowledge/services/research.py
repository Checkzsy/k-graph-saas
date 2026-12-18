"""知识库专题研究：显式委托、网页监测、授权读取与报告交付。"""

from datetime import timedelta

from k_graph_saas.infrastructure.postgres.manager import pg_manager
from k_graph_saas.modules.background_jobs.dispatch import dispatch_job
from k_graph_saas.modules.extensions.web import providers as web_providers
from k_graph_saas.modules.extensions.web import services as web_services
from k_graph_saas.modules.extensions.web.schemas import SearchInput
from k_graph_saas.modules.extensions.web.services import available_web_tools
from k_graph_saas.modules.knowledge.base import KBNameConflictError
from k_graph_saas.modules.knowledge.repositories import research as repo
from k_graph_saas.modules.knowledge.research_models import ResearchSource
from k_graph_saas.modules.knowledge.research_types import classify_source_channel, parse_memory_category
from k_graph_saas.modules.knowledge.services import research_inputs as inputs
from k_graph_saas.modules.knowledge.services.research_reports import export_report
from k_graph_saas.shared.datetime import utc_now
from k_graph_saas.shared.errors import InvalidInputError, StateConflictError


async def create_topic(request: inputs.Topic, uid: str) -> dict:
    """只创建由发起人读取的 Milvus 库；没有网络能力或超出供应商限制时不留下空库。"""
    from k_graph_saas.modules.knowledge.runtime import knowledge_base

    await validate_search(request)
    try:
        kb = await knowledge_base.create_knowledge_base(
            name=request.name,
            description=request.query,
            embedding_model_spec=request.embedding_model_spec,
            kb_type="milvus",
            created_by=uid,
            share_config={"version": 2, "read_scope": {"access_level": "user", "user_uids": [uid]}, "manage_scope": None},
        )
    except KBNameConflictError:
        raise StateConflictError("同名知识库已经存在，可以进入该库继续研究") from None
    except ValueError:
        raise InvalidInputError("请检查专题名称与嵌入模型", code="research_invalid_topic") from None
    # 建库与投递是两个独立事实。登记失败时返回已创建的库，界面可以在原库重试。
    try:
        return await submit_search(kb.kb_id, uid, request, checked=True)
    except Exception:
        return {"kb_id": kb.kb_id, "job_id": None, "message": "知识库已创建，请在任务记录确认登记结果后重试"}


async def submit_search(kb_id: str, uid: str, request: inputs.Search, *, checked=False) -> dict:
    """只将查询和筛选条件发给已配置的供应商。"""
    if not checked:
        await validate_search(request)
    options = {"sites": request.sites, "count": request.count, "time_range": request.time_range}
    async with pg_manager.get_async_session_context() as session:
        await repo.access(session, kb_id, uid, manage=True, lock=True)
        job_id = await repo.enqueue(session, kb_id, uid, "search", request.query, options)
    await dispatch_job(job_id)
    return {"kb_id": kb_id, "job_id": job_id}


async def subscribe(kb_id: str, uid: str, request: inputs.Subscription) -> dict:
    """首次添加页面就检查；同一页面通过编辑原订阅改变频率。"""
    await require_fetch(request.url, request.fetch_kind)
    key = inputs.digest(request.url)
    async with pg_manager.get_async_session_context() as session:
        await repo.access(session, kb_id, uid, manage=True, lock=True)
        if await repo.by_url(session, kb_id, key):
            raise StateConflictError("该网址已存在，请在来源列表修改频率")
        await repo.check_capacity(session, kb_id)
        row = ResearchSource(
            kb_id=kb_id,
            title=request.url[:400],
            url=request.url,
            url_hash=key,
            fetch_kind=request.fetch_kind,
            owner=uid,
            interval_hours=request.interval_hours,
            next_check_at=next_check(request.interval_hours),
        )
        session.add(row)
        await session.flush()
        job_id = await repo.enqueue(session, kb_id, uid, "check", row.title, repo.check_options(row))
    await dispatch_job(job_id)
    return {"source_id": row.id, "job_id": job_id}


async def schedule(kb_id: str, uid: str, source_id: str, request: inputs.Schedule) -> dict:
    """停订不依赖供应商可用。重设后旧任务不能发布结果。"""
    if request.interval_hours:
        await check_source_fetch(kb_id, uid, source_id)
    async with pg_manager.get_async_session_context() as session:
        await repo.access(session, kb_id, uid, manage=True, lock=True)
        source = await repo.get_source(session, kb_id, source_id, lock=True)
        source.interval_hours = request.interval_hours
        source.next_check_at = next_check(request.interval_hours)
        source.owner = uid
        source.schedule_version += 1
        return {"id": source.id, "interval_hours": source.interval_hours, "next_check_at": source.next_check_at}


async def refresh(kb_id: str, uid: str, source_id: str) -> dict:
    """手动检查与定时检查共用幂等身份。"""
    await check_source_fetch(kb_id, uid, source_id)
    async with pg_manager.get_async_session_context() as session:
        await repo.access(session, kb_id, uid, manage=True, lock=True)
        source = await repo.get_source(session, kb_id, source_id, lock=True)
        job_id = await repo.enqueue(session, kb_id, uid, "check", source.title, repo.check_options(source))
    await dispatch_job(job_id)
    return {"job_id": job_id}


async def remove_source(kb_id: str, uid: str, source_id: str) -> dict:
    """允许管理者移除无历史版本的失败或待采集来源，释放来源配额。"""
    async with pg_manager.get_async_session_context() as session:
        await repo.access(session, kb_id, uid, manage=True, lock=True)
        await repo.remove_source(session, kb_id, source_id)
    return {"ok": True}


async def process_due_research(_context: dict | None = None) -> int:
    """定时入口仅登记已到期的委托；抓取由后台作业负责。"""
    async with pg_manager.get_async_session_context() as session:
        jobs = await repo.due_checks(session)
    for job_id in jobs:
        await dispatch_job(job_id)
    return len(jobs)


async def submit_team(kb_id: str, uid: str, request: inputs.Team) -> dict:
    """锁定用户选择时的版本；排队期间变化时拒绝隐式更换材料。"""
    async with pg_manager.get_async_session_context() as session:
        await repo.access(session, kb_id, uid, manage=True, lock=True)
        source_ids = [s.id for s in request.sources]
        note_ids = [n.id for n in request.notes]
        packet = await repo.team_context(session, kb_id, source_ids, note_ids)
        if any(parse_memory_category(n["text"])[0] == "expired" for n in packet["notes"]):
            raise StateConflictError("请取消勾选已过期的记忆")
        for requested, actual in ((request.sources, packet["sources"]), (request.notes, packet["notes"])):
            if [item.version for item in requested] != [item["version"] for item in actual]:
                raise StateConflictError("来源或记忆已变化，请重新勾选后再生成")
        options = {
            "source_ids": source_ids,
            "note_ids": note_ids,
            "revisions": [r["id"] for r in packet["sources"]],
            "versions": [n["version"] for n in packet["notes"]],
        }
        job_id = await repo.enqueue(session, kb_id, uid, "team", request.question, options)
    await dispatch_job(job_id)
    return {"job_id": job_id}


async def alerts(user) -> dict[str, int]:
    """目录未读提醒以当前共享范围为准。"""
    async with pg_manager.get_async_session_context() as session:
        return await repo.alerts(session, user)


async def workspace(kb_id: str, uid: str) -> dict:
    """研究摘要只供当前角色；不包含供应商凭据。"""
    async with pg_manager.get_async_session_context() as session:
        kb, can_manage = await repo.access(session, kb_id, uid)
        state = await repo.state(session, kb, uid, can_manage)
    for source in state["sources"]:
        source["channel"] = classify_source_channel(source["url"])
    return state


async def history(kb_id: str, uid: str, source_id: str | None, before: int | None) -> dict:
    """历史事件按新版优先提供，支持按来源和游标翻页。"""
    async with pg_manager.get_async_session_context() as session:
        await repo.access(session, kb_id, uid)
        if source_id:
            await repo.get_source(session, kb_id, source_id)
        rows = await repo.feed(session, kb_id, source_id=source_id, before=before, limit=51)
        return {"items": rows[:50], "has_more": len(rows) > 50}


async def revision(kb_id: str, uid: str, revision_id: int) -> dict:
    """提供明确标识为历史版本的文本，不将旧文档标为当前原文。"""
    async with pg_manager.get_async_session_context() as session:
        await repo.access(session, kb_id, uid)
        row = await repo.revision(session, kb_id, revision_id)
        source = await repo.get_source(session, kb_id, row.source_id)
        return {
            "id": row.id,
            "source_id": row.source_id,
            "version": row.version,
            "current_version": source.revision,
            "title": row.title,
            "content": row.content,
            "url": source.url,
            "kind": row.kind,
            "digest": row.digest,
            "captured_at": row.captured_at,
            "provider": row.provider,
        }


async def acknowledge(kb_id: str, uid: str, through: int) -> dict:
    """读者仅更新自己的进度。"""
    async with pg_manager.get_async_session_context() as session:
        await repo.access(session, kb_id, uid)
        await repo.acknowledge(session, kb_id, uid, through)
    return {"ok": True}


async def save_memory(kb_id: str, uid: str, text: str | None, note_id: str | None = None, version: int | None = None) -> dict:
    """记忆是知识库团队共享资料，只有管理者可以写入。"""
    async with pg_manager.get_async_session_context() as session:
        await repo.access(session, kb_id, uid, manage=True, lock=True)
        return {"id": await repo.save_note(session, kb_id, uid, text, note_id, version)}


async def report(kb_id: str, uid: str, run_id: str, fmt: str | None = None) -> str | dict:
    """历史报告使用生成时的正文编号，重新校验库权限后交付。"""
    async with pg_manager.get_async_session_context() as session:
        await repo.access(session, kb_id, uid)
        run = await repo.get_run(session, kb_id, run_id)
        if run.kind != "team" or not (run.outcome or {}).get("sections"):
            raise StateConflictError("报告尚未生成")
        if fmt:
            return export_report(run.prompt, run.outcome, fmt)
        return {"id": run.id, "question": run.prompt, **run.outcome}


def next_check(hours: int):
    """只排未来的检查，不补跑停机期间的收费请求。"""
    return utc_now() + timedelta(hours=hours) if hours else None


async def require_tool(name: str) -> None:
    """未配置时给出明确入口，不返回伪造的网页结果。"""
    if name not in await available_web_tools():
        raise InvalidInputError("请先在设置 → 网络搜索中配置对应供应商", code="research_web_unavailable")


async def validate_search(request: inputs.Search) -> None:
    """建库或登记前复用当前搜索供应商的参数校验，不发起网络请求。"""
    await require_tool("web_search")
    config = await web_services.get_web_configuration()
    provider = config.get("search")
    if not provider or not config.get("keys", {}).get(provider):
        raise InvalidInputError("请先在设置 → 网络搜索中配置对应供应商", code="research_web_unavailable")
    web_providers.search_payload(
        provider,
        SearchInput(query=request.query, count=request.count, time_range=request.time_range, sites=request.sites, include_raw_content=True),
    )


async def check_source_fetch(kb_id: str, uid: str, source_id: str):
    """按真实来源选择读取能力，普通网页与原始订阅不共用内容类型。"""
    async with pg_manager.get_async_session_context() as session:
        await repo.access(session, kb_id, uid, manage=True)
        source = await repo.get_source(session, kb_id, source_id)
    await require_fetch(source.url, source.fetch_kind)


async def require_fetch(url: str, fetch_kind: str):
    """显式订阅使用既有域名白名单；不以网页摘要冒充原始订阅。"""
    from k_graph_saas.modules.knowledge.utils.url_validator import validate_url

    if fetch_kind == "feed":
        if not validate_url(url)[0]:
            raise InvalidInputError("请先由管理员将订阅域名加入 YUXI_URL_WHITELIST", code="feed_host_unavailable")
        return
    await require_tool("web_fetch")
