"""研究工作台的数据范围、任务、订阅与历史读取。"""

import hashlib
import json
from datetime import timedelta

from sqlalchemy import func, select, update
from sqlalchemy.dialects.postgresql import insert

from k_graph_saas.infrastructure.postgres.manager import pg_manager
from k_graph_saas.modules.background_jobs.dispatch import register_job_in_session
from k_graph_saas.modules.background_jobs.models import BackgroundJobRecord as Job
from k_graph_saas.modules.identity.models import User
from k_graph_saas.modules.identity.permissions import ResourcePermission, resolve_knowledge_base_permission
from k_graph_saas.modules.knowledge.models import KnowledgeBase, KnowledgeFile
from k_graph_saas.modules.knowledge.repositories.directories import DirectoryRepository
from k_graph_saas.modules.knowledge.research_models import ResearchFrame as Frame
from k_graph_saas.modules.knowledge.research_models import ResearchNote as Note
from k_graph_saas.modules.knowledge.research_models import ResearchRead as Read
from k_graph_saas.modules.knowledge.research_models import ResearchRevision as Revision
from k_graph_saas.modules.knowledge.research_models import ResearchRun as Run
from k_graph_saas.modules.knowledge.research_models import ResearchSource as Source
from k_graph_saas.shared.datetime import utc_now
from k_graph_saas.shared.errors import PermissionDeniedError, ResourceNotFoundError, StateConflictError


async def research_user(session, uid: str, *, lock: bool = False) -> User:
    """在研究查询所在事务检查当前用户和锁定状态。"""
    query = select(User).where(User.uid == uid, User.is_deleted == 0)
    user = await session.scalar(query.with_for_update(read=True) if lock else query)
    if not user or not user.department_id or user.role not in {"admin", "superadmin"} or user.is_login_locked():
        raise PermissionDeniedError("当前账号没有研究权限")
    return user


async def access(session, kb_id: str, uid: str, *, manage: bool = False, lock: bool = False) -> tuple[KnowledgeBase, bool]:
    """每次执行从 PG 重查用户和共享范围。写入使用与文件操作一致的目录锁。"""
    if lock:
        kb = await DirectoryRepository().lock(session, kb_id)
    else:
        kb = await session.scalar(select(KnowledgeBase).where(KnowledgeBase.kb_id == kb_id, KnowledgeBase.deleted_at.is_(None)))
    if not kb or kb.kb_type != "milvus":
        raise ResourceNotFoundError("未找到本地专题知识库")
    user = await research_user(session, uid, lock=lock)
    permission = resolve_knowledge_base_permission(user, kb)
    can_manage = permission == ResourcePermission.MANAGE
    if permission == ResourcePermission.NONE or (manage and not can_manage):
        raise PermissionDeniedError("无权访问该专题或执行此操作")
    return kb, can_manage


async def enqueue(session, kb_id: str, uid: str, kind: str, prompt: str, options: dict) -> str:
    """以查询或具体来源去重活动委托，队列只携带路由标识。"""
    fingerprint = hashlib.sha256(json.dumps([kind, uid, prompt, options], sort_keys=True).encode()).hexdigest()
    payload = {"kb_id": kb_id, "intent": fingerprint}
    job, created = await register_job_in_session(
        session,
        name={"search": "专题联网研究", "check": "网页变化检查", "team": "研究团队报告"}[kind],
        job_type="knowledge_research",
        payload=payload,
        payload_match=payload,
    )
    if created:
        session.add(Run(id=job.id, kb_id=kb_id, kind=kind, operator=uid, prompt=prompt, options=options))
    return job.id


async def due_checks(session) -> list[str]:
    """只登记明确订阅且已到期的网页；并行 worker 跳过已锁行。"""
    now = utc_now()
    rows = (
        await session.scalars(
            select(Source)
            .join(KnowledgeBase, Source.kb_id == KnowledgeBase.kb_id)
            .where(KnowledgeBase.deleted_at.is_(None), Source.interval_hours > 0, Source.next_check_at <= now)
            .order_by(Source.next_check_at, Source.id)
            .limit(20)
            .with_for_update(of=Source, skip_locked=True)
        )
    ).all()
    jobs = []
    for row in rows:
        try:
            await access(session, row.kb_id, row.owner, manage=True)
        except (PermissionDeniedError, ResourceNotFoundError):
            row.interval_hours = 0
            row.next_check_at = None
            row.schedule_version += 1
            row.last_error = "订阅人已无管理权限，监测已暂停"
            continue
        jobs.append(await enqueue(session, row.kb_id, row.owner, "check", row.title, check_options(row)))
        row.next_check_at = now + timedelta(hours=row.interval_hours)
    return jobs


def check_options(source: Source) -> dict:
    """锁定本次订阅设置和起始版本，停订或新版本发布使旧任务失效。"""
    return {"source_id": source.id, "schedule_version": source.schedule_version, "revision": source.revision}


async def get_run(session, kb_id: str, run_id: str) -> Run:
    """作业 ID 和知识库必须同时匹配。"""
    run = await session.scalar(select(Run).where(Run.kb_id == kb_id, Run.id == run_id))
    if run is None:
        raise ResourceNotFoundError("研究任务不存在")
    return run


async def get_source(session, kb_id: str, source_id: str, *, lock: bool = False) -> Source:
    """按库查来源，不把其他库的来源作为本库版本返回。"""
    query = select(Source).where(Source.kb_id == kb_id, Source.id == source_id)
    row = await session.scalar(query.with_for_update() if lock else query)
    if row is None:
        raise ResourceNotFoundError("来源不存在")
    return row


async def by_url(session, kb_id: str, url_hash: str) -> Source | None:
    """调用方持有目录锁，库内按 URL 指纹唯一。"""
    return await session.scalar(select(Source).where(Source.kb_id == kb_id, Source.url_hash == url_hash).with_for_update())


async def alerts(session, user: User) -> dict[str, int]:
    """在目录中只显示当前用户有权读取的未读变化数量，不披露网页或正文。"""
    rows = await session.execute(
        select(KnowledgeBase, func.count(Revision.id))
        .join(Revision, Revision.kb_id == KnowledgeBase.kb_id)
        .outerjoin(Read, (Read.kb_id == KnowledgeBase.kb_id) & (Read.uid == user.uid))
        .where(
            KnowledgeBase.deleted_at.is_(None),
            KnowledgeBase.kb_type == "milvus",
            Revision.version > 1,
            Revision.id > func.coalesce(Read.through, 0),
        )
        .group_by(KnowledgeBase.id)
    )
    return {kb.kb_id: count for kb, count in rows if resolve_knowledge_base_permission(user, kb) != ResourcePermission.NONE}


async def state(session, kb: KnowledgeBase, uid: str, can_manage: bool) -> dict:
    """只传看板需要的元数据；正文、历史帧和报告在显式打开时读取。"""
    kb_id = kb.kb_id
    sources = (
        await session.execute(
            select(Source, KnowledgeFile.status)
            .outerjoin(
                KnowledgeFile,
                (KnowledgeFile.kb_id == kb_id) & (KnowledgeFile.file_id == Source.file_id) & KnowledgeFile.deleted_at.is_(None),
            )
            .where(Source.kb_id == kb_id)
            .order_by(Source.created_at.desc(), Source.id)
        )
    ).all()
    runs = (
        await session.execute(
            select(Run, Job.status, Job.progress)
            .outerjoin(Job, Job.id == Run.id)
            .where(Run.kb_id == kb_id)
            .order_by(Run.created_at.desc())
            .limit(40)
        )
    ).all()
    notes = (await session.scalars(select(Note).where(Note.kb_id == kb_id).order_by(Note.updated_at.desc()))).all()
    through = (await session.scalar(select(Read.through).where(Read.uid == uid, Read.kb_id == kb_id))) or 0
    changes = await session.scalar(
        select(func.count()).select_from(Revision).where(Revision.kb_id == kb_id, Revision.id > through, Revision.version > 1)
    )
    latest = await feed(session, kb_id, limit=30)
    reports = (
        await session.execute(
            select(Run.id, Run.created_at, Run.prompt, Run.operator)
            .where(
                Run.kb_id == kb_id,
                Run.kind == "team",
                Run.outcome["sections"].as_string().is_not(None),
            )
            .order_by(Run.created_at.desc())
            .limit(100)
        )
    ).mappings()
    frames = (
        await session.execute(
            select(Frame.id, Frame.title, Frame.captured_at, Frame.node_count, Frame.edge_count)
            .where(Frame.kb_id == kb_id)
            .order_by(Frame.id.desc())
            .limit(60)
        )
    ).mappings()
    return {
        "kb_id": kb_id,
        "name": kb.name,
        "can_manage": can_manage,
        "as_of": utc_now(),
        "unread": changes,
        "through": through,
        "sources": [
            {
                "id": s.id,
                "title": s.title,
                "url": s.url,
                "file_id": s.file_id,
                "file_status": status,
                "revision": s.revision,
                "checked_at": s.checked_at,
                "interval_hours": s.interval_hours,
                "next_check_at": s.next_check_at,
                "last_error": s.last_error,
            }
            for s, status in sources
        ],
        "runs": [
            {
                "id": run.id,
                "kind": run.kind,
                "prompt": run.prompt,
                "created_at": run.created_at,
                "operator": run.operator,
                "status": status or ("success" if run.outcome and not run.outcome.get("failed") else "expired"),
                "progress": progress,
                "summary": (run.outcome or {}).get("summary"),
                "published": (run.outcome or {}).get("published", 0),
            }
            for run, status, progress in runs
        ],
        "notes": [{"id": n.id, "text": n.text, "author": n.author, "updated_at": n.updated_at, "version": n.version} for n in notes],
        "frames": [dict(row) for row in frames],
        "reports": [dict(row) for row in reports],
        "feed": latest,
    }


async def feed(session, kb_id: str, *, limit: int = 50, source_id: str | None = None, before: int | None = None) -> list[dict]:
    """按变化 ID 倒序翻页，保持时间轴和提醒使用同一事实。"""
    query = select(
        Revision.id,
        Revision.source_id,
        Revision.title,
        Revision.version,
        Revision.kind,
        Revision.provider,
        Revision.captured_at,
        Revision.digest,
        Revision.file_id,
        Revision.run_id,
        func.left(Revision.content, 210).label("excerpt"),
    ).where(Revision.kb_id == kb_id)
    if before is not None:
        query = query.where(Revision.id < before)
    if source_id is not None:
        query = query.where(Revision.source_id == source_id)
    rows = (await session.execute(query.order_by(Revision.id.desc()).limit(limit))).mappings()
    return [dict(r) for r in rows]


async def revision(session, kb_id: str, revision_id: int) -> Revision:
    """只接受当前库归档的版本。"""
    row = await session.scalar(select(Revision).where(Revision.kb_id == kb_id, Revision.id == revision_id))
    if not row:
        raise ResourceNotFoundError("该版本不存在")
    return row


async def acknowledge(session, kb_id: str, uid: str, through: int) -> None:
    """确认不超过浏览器看到的游标；旧请求不回退阅读进度。"""
    await revision(session, kb_id, through)
    stmt = insert(Read).values(kb_id=kb_id, uid=uid, through=through)
    await session.execute(
        stmt.on_conflict_do_update(index_elements=["kb_id", "uid"], set_={"through": func.greatest(Read.through, through)})
    )


async def save_note(session, kb_id: str, uid: str, text: str | None, note_id: str | None, version: int | None) -> str:
    """新增、修订和移除知识库记忆；旧稿不能覆盖他人的修订。"""
    if note_id:
        note = await session.scalar(select(Note).where(Note.kb_id == kb_id, Note.id == note_id).with_for_update())
        if note is None:
            raise ResourceNotFoundError("记忆不存在")
        if note.version != version:
            raise StateConflictError("记忆已变化，请刷新后重试")
        if text is None:
            await session.delete(note)
            return note_id
        note.text, note.author, note.version = text, uid, note.version + 1
        return note_id
    if await session.scalar(select(func.count()).select_from(Note).where(Note.kb_id == kb_id)) >= 100:
        raise StateConflictError("每个专题最多保存 100 条记忆")
    note = Note(kb_id=kb_id, author=uid, text=text)
    session.add(note)
    await session.flush()
    return note.id


async def team_context(session, kb_id: str, source_ids: list[str], note_ids: list[str]) -> dict:
    """按选择次序绑定来源与记忆的当前版本。没有命中的 ID 不得用其他材料补位。"""
    rows = (
        await session.execute(
            select(Source, Revision)
            .join(Revision, (Revision.source_id == Source.id) & (Revision.version == Source.revision))
            .where(Source.kb_id == kb_id, Source.id.in_(source_ids))
        )
    ).all()
    indexed = {
        s.id: {"id": r.id, "version": r.version, "title": r.title, "url": s.url, "kind": r.kind, "excerpt": r.content[:2800]}
        for s, r in rows
    }
    notes = (await session.scalars(select(Note).where(Note.kb_id == kb_id, Note.id.in_(note_ids)))).all()
    by_id = {n.id: {"id": n.id, "version": n.version, "text": n.text} for n in notes}
    if set(indexed) != set(source_ids) or set(by_id) != set(note_ids):
        raise StateConflictError("选定的来源或记忆不存在，或尚未采集")
    return {"sources": [indexed[k] for k in source_ids], "notes": [by_id[k] for k in note_ids]}


async def check_capacity(session, kb_id: str) -> None:
    """约束单个专题的自动收集规模，避免无界订阅。"""
    if await session.scalar(select(func.count()).select_from(Source).where(Source.kb_id == kb_id)) >= 200:
        raise StateConflictError("每个专题最多保留 200 个来源")


async def remove_source(session, kb_id: str, source_id: str) -> None:
    """只允许移除尚无历史版本的来源，并标记其活动检查任务为已取消。"""
    source = await get_source(session, kb_id, source_id, lock=True)
    revisions = await session.scalar(
        select(func.count()).select_from(Revision).where(Revision.kb_id == kb_id, Revision.source_id == source_id)
    )
    if source.revision > 0 or source.file_id is not None or revisions:
        raise StateConflictError("已有历史版本的来源不可移除，可改为仅手动检查")
    run_ids = (
        await session.scalars(
            select(Run.id).where(Run.kb_id == kb_id, Run.kind == "check", Run.options["source_id"].as_string() == source_id)
        )
    ).all()
    if run_ids:
        await session.execute(update(Job).where(Job.id.in_(run_ids), Job.status.in_(("pending", "running"))).values(cancel_requested=1))
    await session.delete(source)


async def document_is_referenced(kb_id: str, file_id: str) -> bool:
    """按持久指针确认研究文档是否已提交，避免回收已发布的 MinIO 对象。"""
    async with pg_manager.get_async_session_context() as session:
        in_files = await session.scalar(
            select(KnowledgeFile.file_id).where(KnowledgeFile.kb_id == kb_id, KnowledgeFile.file_id == file_id).limit(1)
        )
        if in_files is not None:
            return True
        in_revisions = await session.scalar(select(Revision.id).where(Revision.kb_id == kb_id, Revision.file_id == file_id).limit(1))
        return in_revisions is not None
