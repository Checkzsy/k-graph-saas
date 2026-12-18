"""历史帧只取当前可见实体与三元组，存储稳定业务 ID 而非 Neo4j 临时 ID。"""

from sqlalchemy import func, select

from k_graph_saas.modules.knowledge.models import (
    KnowledgeChunk,
    KnowledgeFile,
    KnowledgeGraphEntity,
    KnowledgeGraphEntityMention,
    KnowledgeGraphTriple,
    KnowledgeGraphTripleMention,
)
from k_graph_saas.modules.knowledge.research_models import ResearchFrame
from k_graph_saas.shared.errors import ResourceNotFoundError


async def projection(session, kb_id: str) -> dict:
    """一个 SQL 快照读取有当前依据的前 500 个实体和最多 1,000 条内部关系。"""
    chunk, file = KnowledgeChunk, KnowledgeFile
    visible = (
        select(chunk.chunk_id)
        .join(file, (chunk.file_id == file.file_id) & (chunk.kb_id == file.kb_id))
        .where(
            chunk.kb_id == kb_id,
            chunk.graph_structure_indexed.is_(True),
            chunk.generation == file.active_generation,
            file.deleted_at.is_(None),
            file.is_folder.is_(False),
        )
    ).cte("visible")
    node, mention = KnowledgeGraphEntity, KnowledgeGraphEntityMention
    ids = select(mention.entity_id).join(visible, visible.c.chunk_id == mention.chunk_id).where(mention.kb_id == kb_id)
    # 使用规范名，避免引用同一实体已撤销的提及文本。
    nodes = (
        select(node.entity_id.label("id"), node.normalized_name.label("name"), node.label.label("type"))
        .where(node.kb_id == kb_id, node.entity_id.in_(ids))
        .order_by(node.entity_id)
        .limit(501)
        .cte("nodes")
    )
    keys = select(nodes.c.id).order_by(nodes.c.id).limit(500)
    edge, triple = KnowledgeGraphTriple, KnowledgeGraphTripleMention
    triples = select(triple.triple_id).join(visible, visible.c.chunk_id == triple.chunk_id).where(triple.kb_id == kb_id)
    edges = (
        select(
            edge.triple_id.label("id"),
            edge.source_entity_id.label("source_id"),
            edge.target_entity_id.label("target_id"),
            edge.relation_type.label("type"),
        )
        .where(edge.kb_id == kb_id, edge.triple_id.in_(triples), edge.source_entity_id.in_(keys), edge.target_entity_id.in_(keys))
        .order_by(edge.triple_id)
        .limit(1001)
        .cte("edges")
    )
    result = (
        await session.execute(
            select(
                select(func.json_agg(nodes.table_valued())).scalar_subquery(),
                select(func.json_agg(edges.table_valued())).scalar_subquery(),
            )
        )
    ).one()
    all_nodes, all_edges = result[0] or [], result[1] or []
    return {
        "nodes": sorted(all_nodes, key=lambda n: n["id"])[:500],
        "edges": sorted(all_edges, key=lambda e: e["id"])[:1000],
        "limited": len(all_nodes) > 500 or len(all_edges) > 1000,
    }


async def save(session, kb_id, title, graph, digest):
    """相邻相同拓扑复用当前帧，不生成重复历史。"""
    previous = await session.scalar(select(ResearchFrame).where(ResearchFrame.kb_id == kb_id).order_by(ResearchFrame.id.desc()).limit(1))
    if previous and previous.digest == digest:
        return {"id": previous.id, "created": False}
    frame = ResearchFrame(
        kb_id=kb_id, title=title, graph=graph, digest=digest, node_count=len(graph["nodes"]), edge_count=len(graph["edges"])
    )
    session.add(frame)
    await session.flush()
    return {"id": frame.id, "created": True}


async def get(session, kb_id, frame_id):
    """只读取当前知识库的历史帧。"""
    frame = await session.scalar(select(ResearchFrame).where(ResearchFrame.kb_id == kb_id, ResearchFrame.id == frame_id))
    if not frame:
        raise ResourceNotFoundError("快照不存在")
    return {"id": frame.id, "captured_at": frame.captured_at, "title": frame.title, "graph": frame.graph}


async def list_recent(session, kb_id: str, limit: int = 20, *, through: int | None = None) -> list[dict]:
    """按时间正序返回最近若干历史帧（含图拓扑），用于时序演化与冲突分析。"""
    bounded = max(1, min(limit, 30))
    query = select(ResearchFrame).where(ResearchFrame.kb_id == kb_id)
    if through is not None:
        query = query.where(ResearchFrame.id <= through)
    rows = (await session.scalars(query.order_by(ResearchFrame.id.desc()).limit(bounded))).all()
    rows.reverse()
    return [
        {
            "id": row.id,
            "title": row.title,
            "captured_at": row.captured_at,
            "node_count": row.node_count,
            "edge_count": row.edge_count,
            "graph": row.graph,
        }
        for row in rows
    ]


async def earlier_metadata(session, kb_id: str, before: int) -> dict:
    """分页读取更早的帧目录，不取图谱正文。"""
    rows = (
        (
            await session.execute(
                select(ResearchFrame.id, ResearchFrame.title, ResearchFrame.captured_at)
                .where(ResearchFrame.kb_id == kb_id, ResearchFrame.id < before)
                .order_by(ResearchFrame.id.desc())
                .limit(21)
            )
        )
        .mappings()
        .all()
    )
    return {"items": [dict(r) for r in reversed(rows[:20])], "has_more": len(rows) > 20}
