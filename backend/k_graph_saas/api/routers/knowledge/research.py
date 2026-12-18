"""专题研究私有 HTTP 接口；不扩展 Public v1。"""

from typing import Literal

from fastapi import APIRouter, Depends, Path, Query, Response
from fastapi.responses import PlainTextResponse

from k_graph_saas.api.dependencies.auth import get_admin_user
from k_graph_saas.modules.identity.models import User
from k_graph_saas.modules.knowledge.research_types import MemoryCategory
from k_graph_saas.modules.knowledge.services import graph_intelligence, research_frames, research_hub
from k_graph_saas.modules.knowledge.services import research as service
from k_graph_saas.modules.knowledge.services import research_inputs as inputs


def no_store(response: Response):
    """研究内容与访问权限动态变化，不允许共享缓存。"""
    response.headers["Cache-Control"] = "no-store"


research = APIRouter(prefix="/knowledge/research", tags=["research"], dependencies=[Depends(no_store)])


@research.get("/alerts")
async def alerts(user: User = Depends(get_admin_user)):
    """知识库目录未读变化提醒。"""
    return await service.alerts(user)


@research.get("/hub/overview")
async def hub_overview(user: User = Depends(get_admin_user)):
    """跨知识库全局情报中心总览（未读变化、来源渠道分层与专题卡片）。"""
    return await research_hub.hub_overview(user)


@research.get("/hub/graph")
async def hub_graph(kb_ids: list[str] = Query(..., min_length=1, max_length=4), user: User = Depends(get_admin_user)):
    """只合并当前账号可读的图谱，禁止按名称跨库连边。"""
    return await research_hub.combined_graph(user.uid, kb_ids)


@research.get("/hub/memories")
async def hub_memories(
    q: str | None = Query(None, max_length=200, pattern=r"^[^\x00]*$"),
    category: MemoryCategory | None = None,
    kb_id: str | None = Query(None, min_length=1, max_length=80),
    user: User = Depends(get_admin_user),
):
    """跨知识库全局长期记忆检索中心。"""
    return await research_hub.hub_memories(user, q=q, category=category, kb_id=kb_id)


@research.post("/topics")
async def create_topic(request: inputs.Topic, user: User = Depends(get_admin_user)):
    """使用个人可读范围创建专题并登记检索任务。"""
    return await service.create_topic(request, user.uid)


@research.get("/{kb_id}")
async def workspace(kb_id: str, user: User = Depends(get_admin_user)):
    """读取看板与专题活动。"""
    return await service.workspace(kb_id, user.uid)


@research.post("/{kb_id}/search")
async def search(kb_id: str, request: inputs.Search, user: User = Depends(get_admin_user)):
    """在既有库中补充公开来源。"""
    return await service.submit_search(kb_id, user.uid, request)


@research.post("/{kb_id}/sources")
async def subscribe(kb_id: str, request: inputs.Subscription, user: User = Depends(get_admin_user)):
    """添加来源并选择是否订阅。"""
    return await service.subscribe(kb_id, user.uid, request)


@research.put("/{kb_id}/sources/{source_id}")
async def schedule(kb_id: str, source_id: inputs.Id, request: inputs.Schedule, user: User = Depends(get_admin_user)):
    """修改检查频率或暂停订阅。"""
    return await service.schedule(kb_id, user.uid, source_id, request)


@research.post("/{kb_id}/sources/{source_id}/check")
async def recheck(kb_id: str, source_id: inputs.Id, user: User = Depends(get_admin_user)):
    """手动触发一次正文检查。"""
    return await service.refresh(kb_id, user.uid, source_id)


@research.delete("/{kb_id}/sources/{source_id}")
async def remove_source(kb_id: str, source_id: inputs.Id, user: User = Depends(get_admin_user)):
    """移除尚未形成历史版本的来源并释放配额。"""
    return await service.remove_source(kb_id, user.uid, source_id)


@research.get("/{kb_id}/history")
async def history(
    kb_id: str,
    source_id: inputs.Id | None = None,
    before: int | None = Query(None, ge=1, le=2**63 - 1),
    user: User = Depends(get_admin_user),
):
    """读取专题或指定来源的版本时间轴。"""
    return await service.history(kb_id, user.uid, source_id, before)


@research.get("/{kb_id}/history/{revision_id}")
async def revision(kb_id: str, revision_id: int = Path(..., ge=1, le=2**63 - 1), user: User = Depends(get_admin_user)):
    """读取一次采集的固定快照。"""
    return await service.revision(kb_id, user.uid, revision_id)


@research.post("/{kb_id}/read")
async def mark_read(kb_id: str, through: int = Query(..., ge=1, le=2**63 - 1), user: User = Depends(get_admin_user)):
    """仅确认该用户已查看的变化。"""
    return await service.acknowledge(kb_id, user.uid, through)


@research.post("/{kb_id}/memory")
async def add_memory(kb_id: str, request: inputs.Memory, user: User = Depends(get_admin_user)):
    """保存团队记忆。"""
    return await service.save_memory(kb_id, user.uid, request.text)


@research.put("/{kb_id}/memory/{note_id}")
async def update_memory(kb_id: str, note_id: inputs.Id, request: inputs.Memory, user: User = Depends(get_admin_user)):
    """按修订号保存团队记忆。"""
    return await service.save_memory(kb_id, user.uid, request.text, note_id, request.version)


@research.delete("/{kb_id}/memory/{note_id}")
async def delete_memory(kb_id: str, note_id: inputs.Id, version: int = Query(..., ge=1), user: User = Depends(get_admin_user)):
    """按修订号移除团队记忆。"""
    return await service.save_memory(kb_id, user.uid, None, note_id, version)


@research.post("/{kb_id}/team")
async def team(kb_id: str, request: inputs.Team, user: User = Depends(get_admin_user)):
    """按用户选择的来源和记忆生成研究报告。"""
    return await service.submit_team(kb_id, user.uid, request)


@research.get("/{kb_id}/reports/{run_id}")
async def report(kb_id: str, run_id: inputs.Id, fmt: Literal["md", "html"] | None = None, user: User = Depends(get_admin_user)):
    """读取或导出标明来源版本的报告。"""
    result = await service.report(kb_id, user.uid, run_id, fmt)
    if not fmt:
        return result
    return PlainTextResponse(
        result,
        media_type="text/markdown" if fmt == "md" else "text/html",
        headers={
            "Cache-Control": "no-store",
            "Content-Disposition": f'attachment; filename="research-{run_id}.{fmt}"',
            "X-Content-Type-Options": "nosniff",
        },
    )


@research.get("/{kb_id}/frames")
async def current_graph(kb_id: str, user: User = Depends(get_admin_user)):
    """实时图谱摘取当前可见的有依据节点与关系。"""
    return await research_frames.read(kb_id, user.uid)


@research.post("/{kb_id}/frames")
async def snapshot(kb_id: str, request: inputs.Snapshot, user: User = Depends(get_admin_user)):
    """保存库内可见实体关系图谱。"""
    return await research_frames.capture(kb_id, user.uid, request.title)


@research.get("/{kb_id}/frames/earlier")
async def earlier_frames(kb_id: str, before: int = Query(..., ge=1, le=2**63 - 1), user: User = Depends(get_admin_user)):
    """历史帧目录按游标向前翻页。"""
    return await research_frames.earlier(kb_id, user.uid, before)


@research.get("/{kb_id}/frames/{frame_id}")
async def frame(kb_id: str, frame_id: int = Path(..., ge=1, le=2**63 - 1), user: User = Depends(get_admin_user)):
    """按当前读取权限打开历史图谱。"""
    return await research_frames.read(kb_id, user.uid, frame_id)


@research.get("/{kb_id}/evolution")
async def evolution(
    kb_id: str,
    baseline_frame_id: int | None = Query(None, ge=1, le=2**63 - 1),
    target_frame_id: int | None = Query(None, ge=1, le=2**63 - 1),
    include_graph: bool = False,
    user: User = Depends(get_admin_user),
):
    """对比实时图谱与历史帧，输出新增/失效事实、时序指标与事实冲突雷达。"""
    return await graph_intelligence.get_evolution(
        kb_id, user.uid, baseline_frame_id=baseline_frame_id, target_frame_id=target_frame_id, include_graph=include_graph
    )


@research.get("/{kb_id}/impact/{revision_id}")
async def revision_impact(
    kb_id: str,
    revision_id: int = Path(..., ge=1, le=2**63 - 1),
    user: User = Depends(get_admin_user),
):
    """分析单次网页版本更新影响到的图谱实体、关系与历史研究报告。"""
    return await research_hub.revision_impact(kb_id, revision_id, user.uid)
