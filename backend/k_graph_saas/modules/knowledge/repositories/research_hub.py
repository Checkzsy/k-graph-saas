"""跨库聚合读模型，按用户当前权限获取记忆、动态和报告引用。"""

from __future__ import annotations

from typing import Any

from sqlalchemy import case, func, or_, select

from k_graph_saas.infrastructure.postgres.manager import pg_manager
from k_graph_saas.modules.identity.models import User
from k_graph_saas.modules.identity.permissions import ResourcePermission, resolve_knowledge_base_permission
from k_graph_saas.modules.knowledge.models import (
    KnowledgeBase,
    KnowledgeChunk,
    KnowledgeFile,
    KnowledgeGraphEntity,
    KnowledgeGraphEntityMention,
    KnowledgeGraphTriple,
    KnowledgeGraphTripleMention,
)
from k_graph_saas.modules.knowledge.repositories import research as research_repo
from k_graph_saas.modules.knowledge.research_models import (
    ResearchFrame,
    ResearchNote,
    ResearchRead,
    ResearchRevision,
    ResearchRun,
    ResearchSource,
)
from k_graph_saas.modules.knowledge.research_types import (
    MEMORY_TAG_PREFIXES,
    MemoryCategory,
    classify_source_channel,
    parse_memory_category,
)
from k_graph_saas.shared.datetime import utc_isoformat


async def _readable_milvus_kbs(session, user: User) -> list[KnowledgeBase]:
    """只返回有读取权限的本地知识库。"""
    rows = (
        await session.scalars(
            select(KnowledgeBase)
            .where(KnowledgeBase.deleted_at.is_(None), KnowledgeBase.kb_type == "milvus")
            .order_by(KnowledgeBase.updated_at.desc(), KnowledgeBase.id.desc())
        )
    ).all()
    return [kb for kb in rows if resolve_knowledge_base_permission(user, kb) != ResourcePermission.NONE]


async def hub_overview(user: User) -> dict[str, Any]:
    """汇总当前管理员可读的全部 Milvus 专题知识库情报、变化流与来源渠道分布。"""
    async with pg_manager.get_async_session_context() as session:
        user = await research_repo.research_user(session, user.uid)
        kbs = await _readable_milvus_kbs(session, user)
        if not kbs:
            return {
                "summary": {
                    "kb_count": 0,
                    "total_unread": 0,
                    "total_sources": 0,
                    "total_memories": 0,
                    "total_frames": 0,
                },
                "kb_cards": [],
                "recent_changes": [],
                "channel_counts": {"official_release": 0, "news_fact": 0, "community_opinion": 0, "unverified": 0},
            }

        kb_ids = [kb.kb_id for kb in kbs]
        kb_name_map = {kb.kb_id: kb.name for kb in kbs}
        unread_map = await research_repo.alerts(session, user)

        source_rows = (
            await session.execute(
                select(ResearchSource.kb_id, ResearchSource.url, ResearchSource.interval_hours).where(ResearchSource.kb_id.in_(kb_ids))
            )
        ).all()
        source_counts: dict[str, int] = {}
        monitored_counts: dict[str, int] = {}
        channel_counts = {"official_release": 0, "news_fact": 0, "community_opinion": 0, "unverified": 0}
        for kb_id, url, interval_hours in source_rows:
            source_counts[kb_id] = source_counts.get(kb_id, 0) + 1
            if interval_hours and interval_hours > 0:
                monitored_counts[kb_id] = monitored_counts.get(kb_id, 0) + 1
            channel_counts[classify_source_channel(url)] += 1

        memory_counts = dict(
            (
                await session.execute(
                    select(ResearchNote.kb_id, func.count(ResearchNote.id))
                    .where(ResearchNote.kb_id.in_(kb_ids))
                    .group_by(ResearchNote.kb_id)
                )
            ).all()
        )
        frame_counts = dict(
            (
                await session.execute(
                    select(ResearchFrame.kb_id, func.count(ResearchFrame.id))
                    .where(ResearchFrame.kb_id.in_(kb_ids))
                    .group_by(ResearchFrame.kb_id)
                )
            ).all()
        )

        recent_rows = (
            await session.execute(
                select(
                    ResearchRevision.id,
                    ResearchRevision.kb_id,
                    ResearchRevision.source_id,
                    ResearchRevision.title,
                    ResearchRevision.version,
                    ResearchRevision.kind,
                    ResearchRevision.captured_at,
                    func.left(ResearchRevision.content, 200).label("excerpt"),
                    ResearchSource.url,
                    ResearchRead.through,
                )
                .join(ResearchSource, (ResearchSource.id == ResearchRevision.source_id) & (ResearchSource.kb_id == ResearchRevision.kb_id))
                .outerjoin(ResearchRead, (ResearchRead.kb_id == ResearchRevision.kb_id) & (ResearchRead.uid == user.uid))
                .where(ResearchRevision.kb_id.in_(kb_ids))
                .order_by(ResearchRevision.id.desc())
                .limit(40)
            )
        ).all()

        recent_changes = [
            {
                "id": row.id,
                "kb_id": row.kb_id,
                "kb_name": kb_name_map.get(row.kb_id, row.kb_id),
                "source_id": row.source_id,
                "title": row.title,
                "url": row.url,
                "channel": classify_source_channel(row.url),
                "unread": row.version > 1 and row.id > (row.through or 0),
                "version": row.version,
                "kind": row.kind,
                "captured_at": utc_isoformat(row.captured_at) if row.captured_at else None,
                "excerpt": row.excerpt,
            }
            for row in recent_rows
        ]

        kb_cards = [
            {
                "kb_id": kb.kb_id,
                "name": kb.name,
                "can_manage": resolve_knowledge_base_permission(user, kb) == ResourcePermission.MANAGE,
                "description": kb.description or "",
                "unread": int(unread_map.get(kb.kb_id, 0)),
                "source_count": int(source_counts.get(kb.kb_id, 0)),
                "monitored_count": int(monitored_counts.get(kb.kb_id, 0)),
                "memory_count": int(memory_counts.get(kb.kb_id, 0)),
                "frame_count": int(frame_counts.get(kb.kb_id, 0)),
            }
            for kb in kbs
        ]

        return {
            "summary": {
                "kb_count": len(kbs),
                "total_unread": sum(card["unread"] for card in kb_cards),
                "total_sources": sum(card["source_count"] for card in kb_cards),
                "total_memories": sum(card["memory_count"] for card in kb_cards),
                "total_frames": sum(card["frame_count"] for card in kb_cards),
            },
            "kb_cards": kb_cards,
            "recent_changes": recent_changes,
            "channel_counts": channel_counts,
        }


async def hub_memories(
    user: User,
    *,
    q: str | None = None,
    category: MemoryCategory | None = None,
    kb_id: str | None = None,
) -> dict[str, Any]:
    """跨知识库检索长期记忆，支持关键词与分类过滤。"""
    async with pg_manager.get_async_session_context() as session:
        user = await research_repo.research_user(session, user.uid)
        kbs = await _readable_milvus_kbs(session, user)
        kb_map = {kb.kb_id: kb for kb in kbs}
        target_ids = [kb_id] if kb_id in kb_map else ([] if kb_id is not None else list(kb_map))
        category_key = case(
            *((func.btrim(ResearchNote.text).startswith(prefix), key) for prefix, key in MEMORY_TAG_PREFIXES.items()),
            else_="general",
        )
        criteria = [ResearchNote.kb_id.in_(target_ids)]
        if q and q.strip():
            term = q.strip().casefold()
            names = [key for key in target_ids if term in kb_map[key].name.casefold()]
            criteria.append(or_(func.lower(ResearchNote.text).contains(term, autoescape=True), ResearchNote.kb_id.in_(names)))
        counts = dict((await session.execute(select(category_key, func.count()).where(*criteria).group_by(category_key))).all())
        if category:
            criteria.append(category_key == category)
        rows = (
            await session.scalars(
                select(ResearchNote).where(*criteria).order_by(ResearchNote.updated_at.desc(), ResearchNote.id).limit(201)
            )
        ).all()
        items = []
        for note in rows[:200]:
            cat, body = parse_memory_category(note.text)
            can_manage = resolve_knowledge_base_permission(user, kb_map[note.kb_id]) == ResourcePermission.MANAGE
            items.append(
                {
                    "id": note.id,
                    "kb_id": note.kb_id,
                    "kb_name": kb_map[note.kb_id].name,
                    "can_manage": can_manage,
                    "category": cat,
                    "body": body,
                    "text": note.text,
                    "author": note.author,
                    "version": note.version,
                    "updated_at": utc_isoformat(note.updated_at) if note.updated_at else None,
                }
            )

        return {
            "items": items,
            "truncated": len(rows) > 200,
            "counts": counts,
            "kbs": [
                {
                    "kb_id": kb.kb_id,
                    "name": kb.name,
                    "can_manage": resolve_knowledge_base_permission(user, kb) == ResourcePermission.MANAGE,
                }
                for kb in kbs
            ],
        }


async def _revision_mentions(session, kb_id: str, rev: ResearchRevision) -> dict:
    """只读取版本指针对应的有效图谱提及；不完整的投影不能作为删减证据。"""
    impacted_entities: list[dict[str, Any]] = []
    impacted_relations: list[dict[str, Any]] = []
    target_file_id = rev.file_id
    file = await session.scalar(
        select(KnowledgeFile).where(
            KnowledgeFile.kb_id == kb_id,
            KnowledgeFile.file_id == target_file_id,
            KnowledgeFile.deleted_at.is_(None),
            KnowledgeFile.is_folder.is_(False),
            KnowledgeFile.markdown_file == rev.markdown_key,
        )
    )
    visible_chunks = select(KnowledgeChunk.chunk_id).where(
        KnowledgeChunk.kb_id == kb_id,
        KnowledgeChunk.file_id == target_file_id,
        KnowledgeChunk.graph_structure_indexed.is_(True),
        KnowledgeChunk.generation == (file.active_generation if file else -1),
    )
    if file is not None:
        ent_rows = (
            await session.execute(
                select(KnowledgeGraphEntity.entity_id, KnowledgeGraphEntity.normalized_name, KnowledgeGraphEntity.label)
                .join(
                    KnowledgeGraphEntityMention,
                    (KnowledgeGraphEntityMention.entity_id == KnowledgeGraphEntity.entity_id)
                    & (KnowledgeGraphEntityMention.kb_id == KnowledgeGraphEntity.kb_id),
                )
                .where(
                    KnowledgeGraphEntity.kb_id == kb_id,
                    KnowledgeGraphEntityMention.file_id == target_file_id,
                    KnowledgeGraphEntityMention.chunk_id.in_(visible_chunks),
                )
                .distinct()
                .order_by(KnowledgeGraphEntity.entity_id)
                .limit(41)
            )
        ).all()
        impacted_entities = [{"id": r[0], "name": r[1], "type": r[2]} for r in ent_rows]

        triple_rows = (
            await session.execute(
                select(
                    KnowledgeGraphTriple.triple_id,
                    KnowledgeGraphTriple.source_entity_id,
                    KnowledgeGraphTriple.relation_type,
                    KnowledgeGraphTriple.target_entity_id,
                )
                .join(
                    KnowledgeGraphTripleMention,
                    (KnowledgeGraphTripleMention.triple_id == KnowledgeGraphTriple.triple_id)
                    & (KnowledgeGraphTripleMention.kb_id == KnowledgeGraphTriple.kb_id),
                )
                .where(
                    KnowledgeGraphTriple.kb_id == kb_id,
                    KnowledgeGraphTripleMention.file_id == target_file_id,
                    KnowledgeGraphTripleMention.chunk_id.in_(visible_chunks),
                )
                .distinct()
                .order_by(KnowledgeGraphTriple.triple_id)
                .limit(41)
            )
        ).all()
        entity_ids = {r[1] for r in triple_rows} | {r[3] for r in triple_rows}
        name_map = {}
        if entity_ids:
            name_rows = (
                await session.execute(
                    select(KnowledgeGraphEntity.entity_id, KnowledgeGraphEntity.normalized_name).where(
                        KnowledgeGraphEntity.kb_id == kb_id,
                        KnowledgeGraphEntity.entity_id.in_(entity_ids),
                    )
                )
            ).all()
            name_map = {r[0]: r[1] for r in name_rows}
        impacted_relations = [
            {
                "id": r[0],
                "source_id": r[1],
                "source_name": name_map.get(r[1], r[1]),
                "relation": r[2],
                "target_id": r[3],
                "target_name": name_map.get(r[3], r[3]),
            }
            for r in triple_rows
        ]

    complete = False
    if file is not None:
        total, indexed = (
            await session.execute(
                select(func.count(), func.count().filter(KnowledgeChunk.graph_structure_indexed.is_(True))).where(
                    KnowledgeChunk.kb_id == kb_id,
                    KnowledgeChunk.file_id == target_file_id,
                    KnowledgeChunk.generation == file.active_generation,
                )
            )
        ).one()
        complete = bool(total and indexed == total and len(impacted_entities) <= 40 and len(impacted_relations) <= 40)
    return {"file": file, "entities": impacted_entities[:40], "relations": impacted_relations[:40], "complete": complete}


async def revision_impact(kb_id: str, revision_id: int, uid: str) -> dict[str, Any]:
    """分析单次网页版本变化影响了哪些图谱实体、关系与已有研究报告。"""
    async with pg_manager.get_async_session_context() as session:
        await research_repo.access(session, kb_id, uid)
        rev = await research_repo.revision(session, kb_id, revision_id)
        source = await research_repo.get_source(session, kb_id, rev.source_id)

        current = await _revision_mentions(session, kb_id, rev)
        file, impacted_entities, impacted_relations = current["file"], current["entities"], current["relations"]
        previous = await session.scalar(
            select(ResearchRevision).where(
                ResearchRevision.kb_id == kb_id,
                ResearchRevision.source_id == rev.source_id,
                ResearchRevision.version == rev.version - 1,
            )
        )
        changes = {"status": "no_baseline", "added": [], "removed": [], "new_text_mentions": []}
        if previous is not None:
            old = await _revision_mentions(session, kb_id, previous)
            if current["complete"] and old["complete"]:
                changes["status"] = "compared"
                previous_ids = {e["id"] for e in old["entities"]}
                current_ids = {e["id"] for e in impacted_entities}
                changes["added"] = [e for e in impacted_entities if e["id"] not in previous_ids]
                changes["removed"] = [e for e in old["entities"] if e["id"] not in current_ids]
            else:
                # 旧投影已撤下时，只能证明名称新见于正文，不能声称实体或关系消失。
                changes["status"] = "incomplete"
                old_body, new_body = previous.content.casefold(), rev.content.casefold()
                changes["new_text_mentions"] = [
                    e for e in impacted_entities if e["name"] and e["name"].casefold() in new_body and e["name"].casefold() not in old_body
                ]

        # 只列确实被报告章节引用、且快照版本不晚于本次变化的材料。
        prior = (
            await session.execute(
                select(ResearchRevision.id, ResearchRevision.version).where(
                    ResearchRevision.kb_id == kb_id, ResearchRevision.source_id == rev.source_id, ResearchRevision.version <= rev.version
                )
            )
        ).all()
        versions = dict(prior)
        runs = (
            await session.scalars(
                select(ResearchRun)
                .where(ResearchRun.kb_id == kb_id, ResearchRun.kind == "team", ResearchRun.outcome["sections"].as_string().is_not(None))
                .order_by(ResearchRun.created_at.desc())
                .limit(100)
            )
        ).all()
        impacted_reports = []
        for run in runs:
            refs = run.outcome.get("references", [])
            for index, ref in enumerate(refs, 1):
                if ref.get("id") not in versions:
                    continue
                roles = [part["role"] for part in run.outcome["sections"] if index in part.get("citations", [])]
                if roles:
                    impacted_reports.append(
                        {
                            "id": run.id,
                            "question": run.prompt,
                            "version": versions[ref["id"]],
                            "needs_review": versions[ref["id"]] < rev.version,
                            "roles": roles,
                        }
                    )
        return {
            "kb_id": kb_id,
            "revision_id": rev.id,
            "source_id": rev.source_id,
            "title": rev.title,
            "url": source.url,
            "channel": classify_source_channel(source.url),
            "version": rev.version,
            "file_id": rev.file_id,
            "filename": file.filename if file else None,
            "entity_changes": changes,
            "impacted_entities": impacted_entities,
            "impacted_relations": impacted_relations,
            "impacted_reports": impacted_reports,
            "summary": (
                f"版本 v{rev.version} 可核对 {len(impacted_entities)} 个图谱实体、"
                f"{len(impacted_relations)} 条关系以及 {len(impacted_reports)} 份相关报告。"
            ),
        }
