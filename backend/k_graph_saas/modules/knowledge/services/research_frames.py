"""图谱历史帧与大屏实时拓扑。"""

import json

from k_graph_saas.infrastructure.postgres.manager import pg_manager
from k_graph_saas.modules.knowledge.repositories import research as repo
from k_graph_saas.modules.knowledge.repositories import research_frames as frames
from k_graph_saas.modules.knowledge.services.research_inputs import digest
from k_graph_saas.shared.datetime import utc_now


async def capture(kb_id: str, uid: str, title: str) -> dict:
    """由管理者明确保存快照；前端不提供节点或关系正文。"""
    async with pg_manager.get_async_session_context() as session:
        await repo.access(session, kb_id, uid, manage=True, lock=True)
        graph = await frames.projection(session, kb_id)
        fingerprint = digest(json.dumps(graph, sort_keys=True, ensure_ascii=False))
        return await frames.save(session, kb_id, title, graph, fingerprint)


async def read(kb_id: str, uid: str, frame_id: int | None = None) -> dict:
    """实时帧和历史帧均受当前共享权限约束。"""
    async with pg_manager.get_async_session_context() as session:
        await repo.access(session, kb_id, uid)
        if frame_id is not None:
            return await frames.get(session, kb_id, frame_id)
        return {"id": None, "title": "当前图谱", "captured_at": utc_now(), "graph": await frames.projection(session, kb_id)}


async def earlier(kb_id: str, uid: str, before: int) -> dict:
    """只返回当前用户可读库内的一页历史帧目录。"""
    async with pg_manager.get_async_session_context() as session:
        await repo.access(session, kb_id, uid)
        return await frames.earlier_metadata(session, kb_id, before)
