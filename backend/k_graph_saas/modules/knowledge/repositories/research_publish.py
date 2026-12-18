"""将已生成的研究资料、版本与索引意图在同一事务中发布。"""

from sqlalchemy import select

from k_graph_saas.modules.background_jobs.dispatch import register_job_in_session
from k_graph_saas.modules.knowledge.file_status import FileStatus
from k_graph_saas.modules.knowledge.models import KnowledgeFile
from k_graph_saas.modules.knowledge.repositories import research
from k_graph_saas.modules.knowledge.repositories.directories import DirectoryRepository
from k_graph_saas.modules.knowledge.repositories.document_resets import DocumentResetRepository
from k_graph_saas.modules.knowledge.repositories.files import KnowledgeFileRepository
from k_graph_saas.modules.knowledge.research_models import ResearchRevision, ResearchSource
from k_graph_saas.modules.knowledge.utils import resolve_processing_params
from k_graph_saas.shared.datetime import utc_now
from k_graph_saas.shared.errors import StateConflictError


async def publish(session, run, page, document) -> tuple[str, str | None]:
    """持有作业租约时再核对权限、订阅版本与文件状态，重复正文不重复写入。"""
    kb, _ = await research.access(session, run.kb_id, run.operator, manage=True, lock=True)
    await DocumentResetRepository.require_submission(session, kb.kb_id)
    source = await research.by_url(session, kb.kb_id, page.url_hash)
    if run.kind == "check":
        if not source or research.check_options(source) != run.options:
            raise StateConflictError("订阅或来源版本已变化")
    if source is None:
        await research.check_capacity(session, kb.kb_id)
        source = ResearchSource(kb_id=kb.kb_id, url=page.url, url_hash=page.url_hash, title=page.title, owner=run.operator)
        session.add(source)
        await session.flush()
    if source.fetch_kind == "feed" and run.kind == "search":
        # 搜索结果即使来自相同 URL，也不能替代用户明确订阅的原始条目。
        return "kept_feed", None
    if source.checked_at and source.checked_at > run.created_at:
        return "superseded", None
    if source.revision and page.kind == "snippet":
        prior = await current(session, source)
        if prior.kind != "snippet":
            return "kept_full_page", None
    source.checked_at = utc_now()
    source.last_error = None
    if source.digest == page.digest:
        return "unchanged", None
    if not document:
        raise StateConflictError("资料已更新，请重新检查")
    if source.file_id:
        await retire_generated_file(session, source)
    source.revision += 1
    source.title, source.digest, source.file_id = page.title, page.digest, document["id"]
    filename = await DirectoryRepository().available_name(session, kb.kb_id, None, document["name"])
    params = resolve_processing_params(kb.additional_params or {}, {"original_source": page.url})
    file = KnowledgeFile(
        kb_id=kb.kb_id,
        file_id=source.file_id,
        filename=filename,
        original_filename=filename,
        created_by=run.operator,
        file_type="md",
        status=FileStatus.PARSED,
        content_type="text/markdown",
        minio_url=document["original"],
        path=document["original"],
        markdown_file=document["parsed"],
        content_hash=document["digest"],
        file_size=document["size"],
        processing_params=params,
    )
    session.add(file)
    session.add(
        ResearchRevision(
            kb_id=kb.kb_id,
            source_id=source.id,
            version=source.revision,
            digest=page.digest,
            kind=page.kind,
            title=page.title,
            content=page.body,
            file_id=source.file_id,
            markdown_key=document["parsed"],
            run_id=run.id,
            provider=page.provider,
        )
    )
    await session.flush()
    job, _ = await register_job_in_session(
        session,
        name="专题资料入库",
        job_type="knowledge_index",
        payload={"kb_id": kb.kb_id, "operator_id": run.operator, "file_ids": [source.file_id], "params": {}},
    )
    stats = await KnowledgeFileRepository().query_kb_file_stats(kb.kb_id, session=session)
    kb.additional_params = {**(kb.additional_params or {}), "stats": stats}
    return "published", job.id


async def current(session, source):
    """读取该来源已经发布的当前版本。"""
    return (
        await session.scalars(
            select(ResearchRevision).where(
                ResearchRevision.kb_id == source.kb_id,
                ResearchRevision.source_id == source.id,
                ResearchRevision.version == source.revision,
            )
        )
    ).one()


async def retire_generated_file(session, source) -> None:
    """只撤下未被用户改动的托管版本；已编辑、移动或重命名的副本归用户所有。"""
    previous = await current(session, source)
    old = await session.scalar(
        select(KnowledgeFile)
        .where(KnowledgeFile.kb_id == source.kb_id, KnowledgeFile.file_id == previous.file_id, KnowledgeFile.deleted_at.is_(None))
        .with_for_update()
    )
    if not old or old.markdown_file != previous.markdown_key or old.parent_id or old.filename != old.original_filename:
        return
    if old.status in {FileStatus.PARSING, FileStatus.INDEXING}:
        raise StateConflictError("上个版本仍在处理中，请稍后再检查")
    await DocumentResetRepository.require_processing(session, source.kb_id, old.file_id)
    await KnowledgeFileRepository().mark_deleted_in_session(session, old)
    await session.flush()
