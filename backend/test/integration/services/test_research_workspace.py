"""真实 TCP、PostgreSQL、后台作业租约和权限。外部网页、对象存储与模型使用受控边界。"""

import asyncio
import json
from datetime import timedelta
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock

import pytest
from fastapi import FastAPI
from sqlalchemy import func, select, text, update
from sqlalchemy.ext.asyncio import async_sessionmaker

from k_graph_saas.api.errors import domain_error_handler
from k_graph_saas.api.routers.knowledge.research import research
from k_graph_saas.infrastructure.postgres.manager import pg_manager
from k_graph_saas.infrastructure.postgres.schema import get_schema_versions
from k_graph_saas.migrations.research import TABLES, upgrade_research
from k_graph_saas.migrations.schema import (
    create_business_tables,
    create_knowledge_tables,
    create_schema_version_table,
    record_schema_version,
)
from k_graph_saas.modules import models
from k_graph_saas.modules.background_jobs.models import BackgroundJobRecord as Job
from k_graph_saas.modules.extensions.web import services as web
from k_graph_saas.modules.identity.models import Department, User
from k_graph_saas.modules.identity.security import AuthUtils
from k_graph_saas.modules.knowledge.models import KnowledgeBase, KnowledgeChunk, KnowledgeFile, KnowledgeProjectionOutbox
from k_graph_saas.modules.knowledge.repositories.graphs import KnowledgeGraphRepository
from k_graph_saas.modules.knowledge.research_models import ResearchFrame, ResearchRevision, ResearchSource
from k_graph_saas.modules.knowledge.services import research as service
from k_graph_saas.modules.knowledge.services import research_reports, research_worker
from k_graph_saas.shared.datetime import utc_now
from k_graph_saas.shared.errors import DomainError
from k_graph_saas.workers import background_jobs
from test.integration.support.module_audit import serve_http
from test.integration.support.postgres_schema import create_isolated_manager, drop_isolated_schema

pytestmark = [pytest.mark.asyncio, pytest.mark.integration, pytest.mark.self_managed_resources]
ROOT = "/api/knowledge/research"
URL = ROOT + "/a"
SHARE = {"version": 2, "read_scope": {"access_level": "user", "user_uids": ["owner", "reader"]}, "manage_scope": None}


@pytest.fixture()
async def lab(monkeypatch):
    """整个测试只访问隔离 Schema，除 worker 的外部依赖外使用生产服务。"""
    schema, admin, engine, manager = await create_isolated_manager("pytest_research")
    manager.AsyncSession = async_sessionmaker(engine, expire_on_commit=False)
    monkeypatch.setattr(pg_manager, "get_async_session_context", manager.get_async_session_context)
    try:
        await create_business_tables(manager)
        await create_knowledge_tables(manager)
        async with manager.get_async_session_context() as db:
            dept = Department(name="资料组")
            db.add(dept)
            await db.flush()
            users = [
                User(uid=name, username=name, password_hash="fixture", department_id=dept.id, role="admin")
                for name in ("owner", "reader", "other")
            ]
            db.add_all(users)
            await db.flush()
            headers = {
                u.uid: {"Authorization": "Bearer " + AuthUtils.create_access_token({"sub": str(u.id), "auth_method": "password"})}
                for u in users
            }
            for key in ("a", "b"):
                db.add(KnowledgeBase(kb_id=key, name=key, kb_type="milvus", created_by="owner", share_config=SHARE, additional_params={}))
        dispatched = []

        async def capture(job_id):
            dispatched.append(job_id)

        monkeypatch.setattr(service, "dispatch_job", capture)
        monkeypatch.setattr(research_worker, "dispatch_job", capture)
        monkeypatch.setattr(background_jobs, "_publish_pending_after_slot_release", AsyncMock())
        storage = SimpleNamespace(
            KB_BUCKETS={"documents": "knowledgebases", "parsed": "knowledgebases"}, aupload_file=AsyncMock(), adelete_file=AsyncMock()
        )
        monkeypatch.setattr(research_worker, "get_minio_client", lambda: storage)
        monkeypatch.setattr(
            web, "get_web_configuration", AsyncMock(return_value={"keys": {"tavily": "fixture"}, "search": "tavily", "fetch": "tavily"})
        )
        io = AsyncMock()
        monkeypatch.setattr(web, "_post", io)
        app = FastAPI()
        app.add_exception_handler(DomainError, domain_error_handler)
        app.include_router(research, prefix="/api")
        async with serve_http(app) as client:
            client.headers.update(headers["owner"])
            yield SimpleNamespace(
                db=manager.get_async_session_context, client=client, headers=headers, storage=storage, io=io, queue=dispatched
            )
    finally:
        await drop_isolated_schema(schema, admin, engine)


async def execute(lab, job_id, expected="success"):
    """通过真实 handler、claim、heartbeat 和终态路径执行队列中的指定研究任务。"""
    await background_jobs.process_background_job({"worker_id": "isolated"}, job_id)
    async with lab.db() as db:
        job = await db.get(Job, job_id)
        assert job.status == expected, job.error
        assert "research" not in (job.result or {})


async def add_source(lab):
    """保存第一版并检查任务和文件是否已提交。"""
    lab.io.return_value = {"results": [{"title": "记录 A", "raw_content": "收货时间：09:30\n门店：滨江店"}]}
    result = await lab.client.post(URL + "/sources", json={"url": "https://EXAMPLE.org/delivery#old", "interval_hours": 1})
    assert result.status_code == 200, result.text
    await execute(lab, result.json()["job_id"])
    return result.json()["source_id"]


async def test_topic_search_real_files_and_permission_scope(lab):
    """摘要和全文明确区分、片段去重，后台真实登记每个入库动作。"""
    lab.io.side_effect = [
        {
            "results": [
                {"title": "采购", "url": "https://sample.org/a", "raw_content": "同一份采购资料"},
                {"title": "采购", "url": "https://sample.org/a#top", "raw_content": "重复"},
                {"title": "签收", "url": "https://sample.org/b", "content": "只有摘要"},
            ]
        },
        {"results": []},
    ]
    query = {"query": "采购与签收", "count": 3}
    first = await lab.client.post(URL + "/search", json=query)
    second = await lab.client.post(URL + "/search", json=query)
    assert first.status_code == 200 and first.json() == second.json()
    await execute(lab, first.json()["job_id"])
    response = await lab.client.get(URL)
    assert response.headers["cache-control"] == "no-store"
    data = response.json()
    assert len(data["sources"]) == 2 and data["runs"][0]["published"] == 2
    assert {r["kind"] for r in data["feed"]} == {"page", "snippet"}
    assert [x["revision"] for x in data["sources"]] == [1, 1]
    async with lab.db() as db:
        files = (await db.scalars(select(KnowledgeFile))).all()
        assert len(files) == 2 and all(
            f.status == "parsed" and f.markdown_file.startswith("minio://knowledgebases/a/parsed/") for f in files
        )
        jobs = (await db.scalars(select(Job).where(Job.type == "knowledge_index"))).all()
        assert {j.payload["file_ids"][0] for j in jobs} == {f.file_id for f in files}
    assert lab.storage.aupload_file.await_count == 4
    assert (await lab.client.get(URL, headers=lab.headers["reader"])).json()["can_manage"] is False
    assert (await lab.client.post(URL + "/search", json=query, headers=lab.headers["reader"])).status_code == 403
    assert (await lab.client.get(URL, headers=lab.headers["other"])).status_code == 403
    assert (await lab.client.get(ROOT + "/b/history/" + str(data["feed"][0]["id"]))).status_code == 404


async def test_incremental_checks_and_reader_notifications(lab):
    """重复采集不重写，内容变化时旧文件不再作为当前结果，阅读游标独立。"""
    sid = await add_source(lab)
    url = f"{URL}/sources/{sid}"
    duplicate = await lab.client.post(URL + "/sources", json={"url": "https://example.org/delivery", "interval_hours": 0})
    assert duplicate.status_code == 409
    manual = await lab.client.post(url + "/check")
    await execute(lab, manual.json()["job_id"])
    assert lab.storage.aupload_file.await_count == 2
    async with lab.db() as db:
        await db.execute(update(ResearchSource).values(next_check_at=utc_now() - timedelta(seconds=5)))
    assert sum(await asyncio.gather(service.process_due_research(), service.process_due_research())) == 1
    lab.io.return_value = {"results": [{"title": "更新 A", "raw_content": "收货时间：09:45\n门店：滨江店"}]}
    await execute(lab, lab.queue[-1])
    data = (await lab.client.get(URL)).json()
    assert data["unread"] == 1
    assert (await lab.client.get(ROOT + "/alerts")).json() == {"a": 1}
    assert (await lab.client.get(ROOT + "/alerts", headers=lab.headers["other"])).json() == {}
    assert [s["version"] for s in data["feed"]] == [2, 1]
    new, old = data["feed"]
    assert (await lab.client.get(URL + "/history/" + str(old["id"]))).json()["content"].startswith("收货时间：09:30")
    assert (await lab.client.get(URL + "/history", params={"before": new["id"], "source_id": sid})).json()["items"] == [old]
    async with lab.db() as db:
        assert await db.scalar(select(func.count()).select_from(KnowledgeFile).where(KnowledgeFile.deleted_at.is_(None))) == 1
        assert await db.scalar(select(func.count()).select_from(KnowledgeProjectionOutbox)) == 1
    for revision in (new, old):
        assert (await lab.client.post(URL + "/read", params={"through": revision["id"]})).status_code == 200
    assert (await lab.client.get(URL)).json()["unread"] == 0
    assert (await lab.client.get(ROOT + "/alerts")).json() == {}
    assert (await lab.client.get(ROOT + "/alerts", headers=lab.headers["reader"])).json() == {"a": 1}
    assert (await lab.client.get(URL, headers=lab.headers["reader"])).json()["unread"] == 1
    assert (await lab.client.post(URL + "/read", params={"through": new["id"] + 1})).status_code == 404


async def test_cancel_subscription_and_revoke_during_fetch(lab):
    """停订使排队请求失效，读取期间撤权不得创建任何新版本。"""
    sid = await add_source(lab)
    url = f"{URL}/sources/{sid}"
    queued = await lab.client.post(url + "/check")
    assert (await lab.client.put(url, json={"interval_hours": 0})).status_code == 200
    await execute(lab, queued.json()["job_id"], "failed")
    assert lab.io.await_count == 1
    assert not (await lab.client.get(URL)).json()["sources"][0]["last_error"]

    async def revoke(*_):
        async with lab.db() as db:
            await db.execute(update(User).where(User.uid == "owner").values(is_deleted=1))
        return {"results": [{"title": "未授权", "raw_content": "变化后不可见"}]}

    lab.io.side_effect = revoke
    queued = await lab.client.post(url + "/check")
    await execute(lab, queued.json()["job_id"], "failed")
    async with lab.db() as db:
        assert await db.scalar(select(func.count()).select_from(ResearchRevision)) == 1
    assert (await lab.client.get(URL)).status_code == 401


async def test_team_memory_version_references_and_download(lab, monkeypatch):
    """报告按所选记忆锁版，引用与下载都要求同库权限。"""
    sid = await add_source(lab)
    request = await lab.client.post(URL + "/memory", json={"text": "应以收货记录为准"})
    note = request.json()["id"]
    team = {"question": "<b>签收</b>", "sources": [{"id": sid, "version": 1}], "notes": [{"id": note, "version": 1}]}
    assert (await lab.client.post(URL + "/memory", json={"text": "X"}, headers=lab.headers["reader"])).status_code == 403
    queued = (await lab.client.post(URL + "/team", json=team)).json()["job_id"]
    assert (await lab.client.put(URL + "/memory/" + note, json={"text": "以实际签收为准", "version": 1})).status_code == 200
    assert (await lab.client.delete(URL + "/memory/" + note, params={"version": 1})).status_code == 409
    call = AsyncMock(return_value=SimpleNamespace(content=json.dumps({"text": "<i>核实</i>", "citations": [1]})))
    monkeypatch.setattr(models, "select_model", Mock(return_value=SimpleNamespace(call=call)))
    monkeypatch.setattr(research_reports, "system_options", SimpleNamespace(get=AsyncMock(return_value={"default_model": "sample"})))
    await execute(lab, queued, "failed")
    call.assert_not_awaited()
    assert (await lab.client.post(URL + "/team", json=team)).status_code == 409
    team["notes"][0]["version"] = 2
    job = (await lab.client.post(URL + "/team", json=team)).json()["job_id"]
    await execute(lab, job)
    assert call.await_count == 4
    assert "以实际签收为准" in call.await_args.args[0][1]["content"]
    report_url = URL + "/reports/" + job
    report = (await lab.client.get(report_url)).json()
    assert len(report["sections"]) == 4 and report["references"][0]["url"] == "https://example.org/delivery"
    assert (await lab.client.get(URL)).json()["reports"][0]["id"] == job
    assert (await lab.client.get(report_url, params={"fmt": "md"})).text.count("来源编号：") == 4
    html = await lab.client.get(report_url, params={"fmt": "html"})
    assert "&lt;b&gt;" in html.text and "<i>核实" not in html.text and "attachment" in html.headers["content-disposition"]
    assert (await lab.client.get(ROOT + "/b/reports/" + job)).status_code == 404
    assert (await lab.client.get(report_url, headers=lab.headers["other"])).status_code == 403
    lab.io.return_value = {"results": [{"title": "补签", "raw_content": "更正签收时间"}]}
    check = (await lab.client.post(f"{URL}/sources/{sid}/check")).json()
    await execute(lab, check["job_id"])
    new, old = (await lab.client.get(URL)).json()["feed"]
    impact = URL + "/impact/" + str(new["id"])
    data = (await lab.client.get(impact, headers=lab.headers["reader"])).json()
    assert data["filename"] and data["impacted_entities"] == []
    assert data["impacted_reports"] == [
        {"id": job, "version": 1, "needs_review": True, "question": team["question"], "roles": [s["role"] for s in report["sections"]]}
    ]
    previous = (await lab.client.get(URL + "/impact/" + str(old["id"]))).json()
    assert not previous["impacted_reports"][0]["needs_review"] and previous["filename"] is None
    assert (await lab.client.get(impact, headers=lab.headers["other"])).status_code == 403
    assert (await lab.client.get(ROOT + "/b/impact/" + str(new["id"]))).status_code == 404
    assert (await lab.client.delete(URL + "/memory/" + note, params={"version": 2})).status_code == 200


async def test_frames_visible_generation_and_replay(lab):
    """历史拓扑保留截取时事实，当前图不复活过期节点。"""
    async with lab.db() as db:
        db.add(KnowledgeFile(file_id="f", kb_id="a", filename="f.md"))
        await db.flush()
        db.add(KnowledgeChunk(file_id="f", kb_id="a", chunk_id="c", chunk_index=0, content="证据", graph_structure_indexed=True))
    await KnowledgeGraphRepository().upsert_chunk_graph(
        kb_id="a",
        file_id="f",
        chunk_id="c",
        entities=[{"entity_id": k, "kb_id": "a", "normalized_name": k, "label": "组织", "name": k} for k in ("one", "two")],
        triples=[
            {
                "kb_id": "a",
                "triple_id": "t",
                "source_entity_id": "one",
                "target_entity_id": "two",
                "relation_type": "提供",
                "content": "one → two",
            }
        ],
    )
    url = URL + "/frames"
    before = await lab.client.get(url)
    assert before.status_code == 200 and len(before.json()["graph"]["edges"]) == 1
    assert (await lab.client.post(url, json={"title": "未授权"}, headers=lab.headers["reader"])).status_code == 403
    first = (await lab.client.post(url, json={"title": "起点"})).json()
    assert first["created"]
    assert not (await lab.client.post(url, json={"title": "重复"})).json()["created"]
    async with lab.db() as db:
        await db.execute(update(KnowledgeFile).values(active_generation=2))
    assert (await lab.client.get(url)).json()["graph"]["nodes"] == []
    assert (await lab.client.get(url + "/" + str(first["id"]))).json()["graph"] == before.json()["graph"]
    assert (await lab.client.get(ROOT + "/b/frames/" + str(first["id"]))).status_code == 404
    second = (await lab.client.post(url, json={"title": "清空后"})).json()
    params = {"target_frame_id": second["id"], "baseline_frame_id": first["id"], "include_graph": True}
    comparison = (await lab.client.get(URL + "/evolution", params=params)).json()
    assert comparison["target_graph"]["nodes"] == [] and comparison["baseline_graph"] == before.json()["graph"]
    assert [r["frame_id"] for r in comparison["timeline"]] == [first["id"], second["id"]]
    assert comparison["invalidated_relations"][0]["relation"] == "提供"
    first_only = (await lab.client.get(URL + "/evolution", params={"target_frame_id": first["id"], "include_graph": True})).json()
    assert first_only["target_graph"] == before.json()["graph"] and first_only["baseline_graph"] is None
    assert (await lab.client.get(ROOT + "/b/evolution", params=params)).status_code == 404
    assert (await lab.client.get(URL + "/evolution", params=params, headers=lab.headers["other"])).status_code == 403
    async with lab.db() as db:
        await db.execute(update(KnowledgeFile).values(active_generation=1))
    graph_url = ROOT + "/hub/graph"
    selected = {"kb_ids": ["a", "b"]}
    combined = (await lab.client.get(graph_url, params=selected, headers=lab.headers["reader"])).json()
    assert {n["id"] for n in combined["nodes"]} == {"a:one", "a:two"}
    assert combined["edges"] == [{"id": "a:t", "source_id": "a:one", "target_id": "a:two", "type": "提供", "kb_id": "a"}]
    assert (await lab.client.get(graph_url, params={"kb_ids": ["a", "a"]})).status_code == 422
    assert (await lab.client.get(graph_url, params=selected, headers=lab.headers["other"])).status_code == 403


async def test_team_stops_before_editor_on_cancel_revoke_or_memory_change(lab, monkeypatch):
    """三名研究员研读期间取消、改记忆或撤权，不得发生主编第四次收费模型调用。"""
    sid = await add_source(lab)
    note_id = (await lab.client.post(URL + "/memory", json={"text": "初版记忆"})).json()["id"]
    monkeypatch.setattr(research_reports, "system_options", SimpleNamespace(get=AsyncMock(return_value={"default_model": "sample"})))

    async def run_case(mutate, expected_status, note_version):
        payload = {"question": "核查结论", "sources": [{"id": sid, "version": 1}], "notes": [{"id": note_id, "version": note_version}]}
        job_id = (await lab.client.post(URL + "/team", json=payload)).json()["job_id"]
        calls = 0

        async def model_call(_messages):
            nonlocal calls
            calls += 1
            if calls == 3:
                await mutate(job_id)
            return SimpleNamespace(content=json.dumps({"text": "阶段意见", "citations": [1]}))

        monkeypatch.setattr(models, "select_model", Mock(return_value=SimpleNamespace(call=AsyncMock(side_effect=model_call))))
        await execute(lab, job_id, expected_status)
        assert calls == 3
        assert (await lab.client.get(URL + "/reports/" + job_id)).status_code in {401, 409}

    async def cancel_job(job_id):
        async with lab.db() as db:
            await db.execute(update(Job).where(Job.id == job_id).values(cancel_requested=1))

    async def edit_memory(_job_id):
        assert (await lab.client.put(URL + "/memory/" + note_id, json={"text": "修订记忆", "version": 1})).status_code == 200

    async def revoke_owner(_job_id):
        async with lab.db() as db:
            await db.execute(update(User).where(User.uid == "owner").values(is_deleted=1))

    await run_case(cancel_job, "cancelled", 1)
    await run_case(edit_memory, "failed", 1)
    await run_case(revoke_owner, "failed", 2)


async def test_lease_loss_cleans_unpublished_research_objects(lab, monkeypatch):
    """上传后发布前丢失作业租约，未发布 MinIO 对象全部回收且不留脏文件。"""
    sid = await add_source(lab)
    lab.storage.aupload_file.reset_mock()
    lab.storage.adelete_file.reset_mock()
    job_id = (await lab.client.post(f"{URL}/sources/{sid}/check")).json()["job_id"]
    lab.io.return_value = {"results": [{"title": "租约变化", "raw_content": "新正文内容触发上传"}]}
    original_store = research_worker.store_document

    async def store_then_lose_lease(kb_id, page):
        doc = await original_store(kb_id, page)
        async with lab.db() as db:
            await db.execute(update(Job).where(Job.id == job_id).values(worker_id="other-worker"))
        return doc

    monkeypatch.setattr(research_worker, "store_document", store_then_lose_lease)
    await background_jobs.process_background_job({"worker_id": "isolated"}, job_id)
    assert lab.storage.aupload_file.await_count == 2
    assert lab.storage.adelete_file.await_count == 2
    async with lab.db() as db:
        assert await db.scalar(select(func.count()).select_from(ResearchRevision)) == 1


async def test_search_rejects_provider_overlong_query_before_enqueue(lab, monkeypatch):
    """超过当前搜索供应商长度限制时在登记前拒绝，不建后台任务、不发起网络请求。"""
    query = "研" * 101
    monkeypatch.setattr(
        web, "get_web_configuration", AsyncMock(return_value={"keys": {"doubao": "fixture"}, "search": "doubao", "fetch": None})
    )
    res_doubao = await lab.client.post(URL + "/search", json={"query": query, "count": 3})
    assert res_doubao.status_code == 422
    assert res_doubao.json()["detail"]["code"] == "web_query_limit" and "100" in res_doubao.json()["detail"]["message"]

    monkeypatch.setattr(
        web, "get_web_configuration", AsyncMock(return_value={"keys": {"deepseek": "fixture"}, "search": "deepseek", "fetch": None})
    )
    res_deepseek = await lab.client.post(
        URL + "/search",
        json={"query": query, "count": 3, "sites": ["example.org"], "time_range": "OneWeek"},
    )
    assert res_deepseek.status_code == 422
    assert res_deepseek.json()["detail"]["code"] == "web_query_limit" and "128" in res_deepseek.json()["detail"]["message"]
    assert lab.queue == []
    lab.io.assert_not_awaited()


async def test_remove_failed_source_frees_capacity_and_blocks_inflight_check(lab):
    """管理者可移除无历史版本的失败来源并使在途检查失效；已有历史版本的来源不可删除。"""
    lab.io.side_effect = ValueError("upstream empty")
    sub = await lab.client.post(URL + "/sources", json={"url": "https://example.org/broken", "interval_hours": 0})
    assert sub.status_code == 200
    sid = sub.json()["source_id"]
    await execute(lab, sub.json()["job_id"], "failed")
    state = (await lab.client.get(URL)).json()
    assert len(state["sources"]) == 1 and state["sources"][0]["revision"] == 0 and state["sources"][0]["last_error"]
    assert (await lab.client.delete(f"{URL}/sources/{sid}", headers=lab.headers["reader"])).status_code == 403

    queued = (await lab.client.post(f"{URL}/sources/{sid}/check")).json()["job_id"]

    async def remove_while_fetching(*_):
        assert (await lab.client.delete(f"{URL}/sources/{sid}")).status_code == 200
        return {"results": [{"title": "迟到正文", "raw_content": "删除后不可复活"}]}

    lab.io.side_effect = remove_while_fetching
    await execute(lab, queued, "cancelled")
    assert (await lab.client.get(URL)).json()["sources"] == []
    assert lab.storage.aupload_file.await_count == 0

    lab.io.side_effect = None
    lab.io.return_value = {"results": [{"title": "恢复成功", "raw_content": "首次成功采集的正文"}]}
    readded = await lab.client.post(URL + "/sources", json={"url": "https://example.org/broken", "interval_hours": 0})
    assert readded.status_code == 200
    await execute(lab, readded.json()["job_id"])
    new_sid = readded.json()["source_id"]
    assert (await lab.client.delete(f"{URL}/sources/{new_sid}")).status_code == 409
    assert len((await lab.client.get(URL)).json()["sources"]) == 1


async def test_upgrade_research_is_explicit_atomic_and_repeatable():
    """维护前只读，升级后检查版本和原数据；不接受其他基线。"""
    schema, admin, engine, manager = await create_isolated_manager("pytest_research_upgrade")
    try:
        await create_business_tables(manager)
        await create_knowledge_tables(manager)
        await create_schema_version_table(manager)
        await record_schema_version(manager, "business", 2)
        await record_schema_version(manager, "knowledge", 2)
        with pytest.raises(RuntimeError, match="冲突"):
            await upgrade_research(manager, apply=True)
        async with engine.begin() as conn:
            for table in reversed(TABLES):
                await conn.execute(text("DROP TABLE " + table.name))
            await conn.execute(text("INSERT INTO knowledge_bases (name,kb_id,kb_type) VALUES ('旧库','old','milvus')"))
        assert (await upgrade_research(manager))["version"] == 2
        assert (await get_schema_versions(manager))["knowledge"] == 2
        assert len((await upgrade_research(manager, apply=True))["created"]) == len(TABLES)
        assert (await upgrade_research(manager, apply=True))["created"] == []
        async with engine.connect() as conn:
            assert await conn.scalar(text("SELECT name FROM knowledge_bases WHERE kb_id='old'")) == "旧库"
        assert (await get_schema_versions(manager)) == {"business": 2, "knowledge": 4}
        # 重建真实 v3 列布局，保留一条已有 XML 网页；演练审计、执行和重入。
        async with engine.begin() as conn:
            await conn.execute(text("ALTER TABLE research_sources DROP COLUMN fetch_kind"))
            await conn.execute(text("UPDATE yuxi_schema_migrations SET version=3 WHERE domain='knowledge'"))
            await conn.execute(
                text(
                    "INSERT INTO research_sources (id,kb_id,url,url_hash,title,owner,revision,interval_hours,schedule_version,created_at) "
                    "VALUES ('old-source','old','https://example.org/legacy.xml','a','旧来源','reader',0,0,1,now())"
                )
            )
        assert (await upgrade_research(manager))["version"] == 3
        assert (await get_schema_versions(manager))["knowledge"] == 3
        assert (await upgrade_research(manager, apply=True))["created"] == ["research_sources.fetch_kind"]
        assert (await upgrade_research(manager, apply=True)) == {"version": 4, "created": []}
        async with engine.connect() as conn:
            assert await conn.scalar(text("SELECT fetch_kind FROM research_sources WHERE id='old-source'")) == "web"
    finally:
        await drop_isolated_schema(schema, admin, engine)


async def test_hub_filters_permissions_versions_and_unread_cursors(lab):
    """先按当前权限确定范围，再过滤分类、正文和库名，查询不改变已读游标。"""
    sid = await add_source(lab)
    lab.io.return_value = {"results": [{"title": "新版", "raw_content": "签收 09:45"}]}
    job_id = (await lab.client.post(f"{URL}/sources/{sid}/check")).json()["job_id"]
    await execute(lab, job_id)
    notes = []
    for key, body in [("a", "[已确认事实] 抽检 100%"), ("b", "[待验证问题] 抽检 _"), ("a", "[已过期] 旧版"), ("b", "通用")]:
        note = await lab.client.post(f"{ROOT}/{key}/memory", json={"text": body})
        notes.append({"id": note.json()["id"], "version": 1})
    team = {"question": "何时签收？", "sources": [{"id": sid, "version": 2}], "notes": [notes[2]]}
    assert (await lab.client.post(URL + "/team", json=team)).status_code == 409
    overview = ROOT + "/hub/overview"
    memories = ROOT + "/hub/memories"
    summary = (await lab.client.get(overview)).json()
    assert summary["summary"] == {"kb_count": 2, "total_unread": 1, "total_sources": 1, "total_memories": 4, "total_frames": 0}
    assert summary["channel_counts"]["unverified"] == 1
    assert [r["unread"] for r in summary["recent_changes"]] == [True, False]
    assert all(row["can_manage"] for row in summary["kb_cards"])
    assert (await lab.client.get(ROOT + "/alerts")).json() == {"a": 1}
    assert (await lab.client.get(overview, headers=lab.headers["other"])).json()["recent_changes"] == []
    all_notes = (await lab.client.get(memories, headers=lab.headers["reader"])).json()
    assert len(all_notes["items"]) == 4 and not any(r["can_manage"] for r in all_notes["items"])
    assert all_notes["counts"] == {"confirmed_fact": 1, "open_question": 1, "expired": 1, "general": 1}
    filtered = (await lab.client.get(memories, params={"q": "抽检", "category": "confirmed_fact"})).json()
    assert [x["body"] for x in filtered["items"]] == ["抽检 100%"]
    assert filtered["counts"] == {"confirmed_fact": 1, "open_question": 1}
    for query in ("%", "_"):
        assert len((await lab.client.get(memories, params={"q": query})).json()["items"]) == 1
    assert (await lab.client.get(memories, params={"q": "A"})).json()["counts"] == {"confirmed_fact": 1, "expired": 1}
    assert (await lab.client.get(memories, params={"kb_id": "no-such-kb"})).json()["items"] == []
    assert (await lab.client.get(memories, headers=lab.headers["other"])).json()["items"] == []
    assert (await lab.client.get(memories, params={"category": "unknown"})).status_code == 422
    assert (await lab.client.get(memories, params={"q": "\x00"})).status_code == 422
    async with lab.db() as db:
        await db.execute(update(KnowledgeBase).where(KnowledgeBase.kb_id == "b").values(share_config=None))
    denied = (await lab.client.get(memories, params={"kb_id": "b"}, headers=lab.headers["reader"])).json()
    assert not denied["items"] and not denied["counts"] and [k["kb_id"] for k in denied["kbs"]] == ["a"]


async def test_raw_subscription_uses_whitelist_and_normalizes_before_versioning(lab, monkeypatch):
    """未放行的订阅不入队；正文规范化后再判重，网页供应商不处理原始 XML。"""
    from k_graph_saas.modules.knowledge.utils import url_fetcher

    url = "https://github.com/org/sample/releases.atom"
    payload = {"url": url, "interval_hours": 1, "fetch_kind": "feed"}
    monkeypatch.delenv("YUXI_URL_WHITELIST", raising=False)
    assert (await lab.client.post(URL + "/sources", json=payload)).status_code == 422 and not lab.queue
    monkeypatch.setenv("YUXI_URL_WHITELIST", "github.com")
    atom = b"<feed><title>Versions</title><entry><title>Release 1</title><content>Notes</content></entry></feed>"
    fetch = AsyncMock(return_value=(atom, url))
    monkeypatch.setattr(url_fetcher, "fetch_url_content", fetch)
    sub = (await lab.client.post(URL + "/sources", json=payload)).json()
    await execute(lab, sub["job_id"])
    fetch.assert_awaited_once_with(url, max_size=2_000_000, subscription=True)
    feed = (await lab.client.get(URL)).json()["feed"]
    data = (await lab.client.get(URL + "/history/" + str(feed[0]["id"]))).json()
    assert data["kind"] == data["provider"] == "feed" and "## Release 1" in data["content"] and "<feed>" not in data["content"]
    fetch.return_value = (atom.replace(b"<entry>", b"  <entry>"), url)
    check = f"{URL}/sources/{sub['source_id']}/check"
    await execute(lab, (await lab.client.post(check)).json()["job_id"])
    fetch.return_value = (b"<html>Not a feed</html>", url)
    await execute(lab, (await lab.client.post(check)).json()["job_id"], "failed")
    assert len((await lab.client.get(URL)).json()["feed"]) == 1
    lab.io.assert_not_awaited()


async def test_older_frame_directory_and_adjacent_baseline(lab):
    """较早目标只和自己的前驱比较，较早目录不加载图正文、不包含另一库。"""
    async with lab.db() as db:
        frames = [
            ResearchFrame(
                kb_id="a",
                title=str(i),
                digest=str(i),
                node_count=1,
                edge_count=0,
                graph={"nodes": [{"id": "n", "name": "节点", "type": "实体"}], "edges": [], "limited": False},
            )
            for i in range(26)
        ]
        db.add_all(frames)
        await db.flush()
        ids = [f.id for f in frames]
    result = (await lab.client.get(URL + "/evolution", params={"target_frame_id": ids[1], "include_graph": True})).json()
    assert result["baseline_frame"]["id"] == ids[0]
    assert result["target_graph"] == result["baseline_graph"]
    page = (await lab.client.get(URL + "/frames/earlier", params={"before": ids[-1]})).json()
    assert page["has_more"] and [f["id"] for f in page["items"]] == ids[5:25]
    assert all("graph" not in f for f in page["items"])
    end = (await lab.client.get(URL + "/frames/earlier", params={"before": ids[5]})).json()
    assert not end["has_more"] and [f["id"] for f in end["items"]] == ids[:5]
    assert (await lab.client.get(ROOT + "/b/frames/earlier", params={"before": ids[-1]})).json()["items"] == []


async def test_hub_rechecks_locked_user_in_research_transaction(lab):
    """三个读取入口都重新检查账号状态，不依赖 HTTP 身份类型是否检查锁定。"""
    from k_graph_saas.modules.knowledge.repositories import research_hub, research
    from k_graph_saas.shared.errors import PermissionDeniedError

    async with lab.db() as db:
        stale = await db.scalar(select(User).where(User.uid == "reader"))
    async with lab.db() as db:
        await db.execute(update(User).where(User.uid == "reader").values(login_locked_until=utc_now() + timedelta(hours=1)))
    for op in (research_hub.hub_overview, research_hub.hub_memories):
        with pytest.raises(PermissionDeniedError):
            await op(stale)
    async with lab.db() as db:
        with pytest.raises(PermissionDeniedError):
            await research.access(db, "a", stale.uid)


async def test_impact_distinguishes_mentions_from_version_changes(lab):
    """当前代的提及可以比较；旧文件不可见时不能据此报告实体已移出。"""
    sid = await add_source(lab)

    async def mentions(file_id, names):
        """为指定版本写真实分块和图谱提及。"""
        cid = "chunk-" + file_id
        async with lab.db() as db:
            db.add(
                KnowledgeChunk(
                    kb_id="a", file_id=file_id, chunk_id=cid, chunk_index=0, content=" ".join(names), graph_structure_indexed=True
                )
            )
        await KnowledgeGraphRepository().upsert_chunk_graph(
            kb_id="a",
            file_id=file_id,
            chunk_id=cid,
            entities=[{"entity_id": n, "kb_id": "a", "normalized_name": n, "name": n, "label": "实体"} for n in names],
            triples=[],
        )

    async with lab.db() as db:
        old = await db.scalar(select(ResearchRevision).where(ResearchRevision.source_id == sid))
        file = await db.scalar(select(KnowledgeFile).where(KnowledgeFile.file_id == old.file_id))
        file.filename = "retain-user-copy.md"
    await mentions(old.file_id, ["保留", "旧仓"])
    lab.io.return_value = {"results": [{"title": "更新", "raw_content": "改由新仓签收，保留原批次"}]}
    await execute(lab, (await lab.client.post(f"{URL}/sources/{sid}/check")).json()["job_id"])
    async with lab.db() as db:
        new = await db.scalar(select(ResearchRevision).where(ResearchRevision.source_id == sid, ResearchRevision.version == 2))
    await mentions(new.file_id, ["新仓", "保留"])
    path = f"{URL}/impact/{new.id}"
    data = (await lab.client.get(path)).json()
    assert {n["name"] for n in data["impacted_entities"]} == {"新仓", "保留"}
    diff = data["entity_changes"]
    assert diff["status"] == "compared" and [n["name"] for n in diff["added"]] == ["新仓"]
    assert [n["name"] for n in diff["removed"]] == ["旧仓"]
    async with lab.db() as db:
        await db.execute(update(KnowledgeFile).where(KnowledgeFile.file_id == old.file_id).values(active_generation=2))
    diff = (await lab.client.get(path)).json()["entity_changes"]
    assert diff["status"] == "incomplete" and not diff["removed"] and not diff["added"]
    assert "新仓" in [n["name"] for n in diff["new_text_mentions"]]
