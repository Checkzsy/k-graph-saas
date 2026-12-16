"""图谱讲解的输入、原始方向、模型协议与来源时效。"""

import json
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock

import pytest
from pydantic import ValidationError

from k_graph_saas.modules import models
from k_graph_saas.modules.knowledge.services import graph_evidence as evidence
from k_graph_saas.shared.errors import InvalidInputError, OperationTimeoutError, StateConflictError, UpstreamError

STEPS = [{"triple_id": "ab", "chunk_id": "c1"}, {"triple_id": "cb", "chunk_id": "c2", "reverse": True}]
VALID = {"summary": "两条关系在乙处相交。", "steps": [{"index": 1, "text": "甲到乙。"}, {"index": 2, "text": "丙到乙，逆向查看。"}]}


def _row(triple, chunk, source, target):
    """服务端查到的事实与原文；不对外暴露完整行。"""
    return {
        "triple_id": triple,
        "chunk_id": chunk,
        "source_entity_id": source,
        "target_entity_id": target,
        "generation": 2,
        "fact": f"{source} → 交付 → {target}",
        "excerpt": f"{source}交付给{target}。",
        "filename": "private.md",
    }


@pytest.fixture()
def path_case(monkeypatch):
    """只替换仓库和模型 I/O，保留序列化、校验与讲解逻辑。"""
    rows = [_row("ab", "c1", "甲", "乙"), _row("cb", "c2", "丙", "乙")]
    query = AsyncMock(return_value=rows)
    monkeypatch.setattr(evidence.KnowledgeGraphRepository, "path_evidence", query)
    monkeypatch.setattr(evidence, "system_options", SimpleNamespace(get=AsyncMock(return_value={"default_model": "local:test"})))
    call = AsyncMock(return_value=SimpleNamespace(content="```json\n" + json.dumps(VALID) + "\n```"))
    select = Mock(return_value=SimpleNamespace(call=call))
    monkeypatch.setattr(models, "select_model", select)
    return SimpleNamespace(request=evidence.GraphPath(steps=STEPS, file_id="a"), rows=rows, query=query, call=call, select=select)


@pytest.mark.parametrize(
    "steps",
    [
        [],
        [STEPS[0]] * 9,
        [{**STEPS[0], "prompt": "替换正文"}],
        [{**STEPS[0], "reverse": "false"}],
        [{**STEPS[0], "chunk_id": " "}],
        [{**STEPS[0], "triple_id": "x" * 65}],
    ],
)
def test_only_bounded_typed_step_references(steps):
    """请求不能提供自由文本、替换正文或混淆遍历方向。"""
    with pytest.raises(ValidationError):
        evidence.GraphPath(steps=steps)


@pytest.mark.asyncio
async def test_narration_uses_server_facts_and_returns_only_bound_steps(path_case):
    """只向模型提交原始事实、原文与阅读方向，不让它选择文件或引用。"""
    case = path_case
    answer = await evidence.explain_path("kb", case.request, "reader")
    case.select.assert_called_once_with(model_spec="local:test", uid="reader", max_retries=0)
    case.query.assert_awaited_with("kb", [("ab", "c1"), ("cb", "c2")], "a")
    assert case.query.await_count == 2
    system, data = case.call.await_args.args[0]
    assert system["role"] == "system" and data["role"] == "user"
    assert json.loads(data["content"]) == [
        {"index": 1, "fact": "甲 → 交付 → 乙", "reverse": False, "excerpt": "甲交付给乙。"},
        {"index": 2, "fact": "丙 → 交付 → 乙", "reverse": True, "excerpt": "丙交付给乙。"},
    ]
    assert answer == {
        "summary": VALID["summary"],
        "steps": [
            {"index": 1, "text": "甲到乙。", "triple_id": "ab", "chunk_id": "c1", "generation": 2},
            {"index": 2, "text": "丙到乙，逆向查看。", "triple_id": "cb", "chunk_id": "c2", "generation": 2},
        ],
    }


@pytest.mark.asyncio
@pytest.mark.parametrize("endpoints", [("丁", "丙"), ("甲", "乙"), ("乙", "乙")])
async def test_disconnected_or_cyclic_path_never_calls_model(path_case, endpoints):
    """第二步反向阅读时，起点必须是乙，终点不能回到甲或乙。"""
    path_case.rows[1] = _row("cb", "c2", *endpoints)
    with pytest.raises(InvalidInputError):
        await evidence.explain_path("kb", path_case.request, "reader")
    path_case.select.assert_not_called()


@pytest.mark.asyncio
@pytest.mark.parametrize("missing", [True, False])
async def test_unusable_source_stops_before_call(path_case, missing):
    """没有精确提及或没有原文时，不请求模型猜测。"""
    if missing:
        path_case.rows.pop()
    else:
        path_case.rows[0]["excerpt"] = " "
    with pytest.raises(StateConflictError):
        await evidence.explain_path("kb", path_case.request, "reader")
    path_case.select.assert_not_called()


@pytest.mark.asyncio
@pytest.mark.parametrize("changed", [{"generation": 3}, {"excerpt": "已修改"}, None])
async def test_inflight_changes_invalidate_whole_result(path_case, changed):
    """同一标识的内容变化、换代或删除都禁止交付旧讲解。"""
    first, second = path_case.rows
    after = [first, {**second, **changed}] if changed else [first]
    path_case.query.side_effect = [path_case.rows, after]
    with pytest.raises(StateConflictError):
        await evidence.explain_path("kb", path_case.request, "reader")
    path_case.call.assert_awaited_once()


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "output",
    [
        "not JSON",
        {**VALID, "steps": VALID["steps"][::-1]},
        {**VALID, "steps": VALID["steps"][:1]},
        {**VALID, "steps": [VALID["steps"][0]] * 2},
        {**VALID, "summary": "  "},
        {**VALID, "steps": [{**VALID["steps"][0], "file_id": "other"}, VALID["steps"][1]]},
    ],
)
async def test_rejects_misaligned_or_untrusted_references(path_case, output):
    """模型不得缺步、乱序、重复或指定自己的引用。"""
    path_case.call.return_value = SimpleNamespace(content=json.dumps(output) if isinstance(output, dict) else output)
    with pytest.raises(UpstreamError):
        await evidence.explain_path("kb", path_case.request, "reader")


@pytest.mark.asyncio
@pytest.mark.parametrize(("failure", "expected"), [(TimeoutError, OperationTimeoutError), (RuntimeError, UpstreamError)])
async def test_provider_detail_stays_private_and_no_automatic_retry(path_case, failure, expected):
    """异常不外泄供应商信息，也不自动重复收费。"""
    path_case.call.side_effect = failure("provider detail")
    with pytest.raises(expected) as exc:
        await evidence.explain_path("kb", path_case.request, "reader")
    assert "provider detail" not in str(exc.value)
    path_case.call.assert_awaited_once()
