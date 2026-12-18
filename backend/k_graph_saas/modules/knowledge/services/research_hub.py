"""面向研究路由的聚合服务，数据查询归 Knowledge 仓库所有。"""

from k_graph_saas.modules.knowledge.repositories.research_hub import hub_memories, hub_overview, revision_impact
from k_graph_saas.modules.knowledge.services import research_frames
from k_graph_saas.shared.datetime import utc_now
from k_graph_saas.shared.errors import InvalidInputError

__all__ = ["hub_memories", "hub_overview", "revision_impact"]


async def combined_graph(uid: str, kb_ids: list[str]) -> dict:
    """按库命名空间汇总最多四个独立图谱，绝不把同名实体推断为同一实体。"""
    if not 1 <= len(kb_ids) <= 4 or len(kb_ids) != len(set(kb_ids)) or any(not 0 < len(k) <= 80 for k in kb_ids):
        raise InvalidInputError("请选择一至四个不同的知识库")
    nodes, edges = [], []
    limited = False
    for kb_id in kb_ids:
        frame = await research_frames.read(kb_id, uid)
        graph = frame["graph"]
        limited = limited or graph["limited"] or len(graph["nodes"]) > 500 // len(kb_ids)
        prefix = kb_id + ":"
        visible = set()
        for node in graph["nodes"][: 500 // len(kb_ids)]:
            visible.add(node["id"])
            nodes.append({**node, "id": prefix + node["id"], "kb_id": kb_id})
        for edge in graph["edges"]:
            if edge["source_id"] in visible and edge["target_id"] in visible:
                edges.append(
                    {
                        **edge,
                        "id": prefix + edge["id"],
                        "source_id": prefix + edge["source_id"],
                        "target_id": prefix + edge["target_id"],
                        "kb_id": kb_id,
                    }
                )
    return {"nodes": nodes, "edges": edges[:1000], "limited": limited or len(edges) > 1000, "captured_at": utc_now()}
