"""多租户图谱并发压测与跨租户隔离校验的单测与负向案例。"""

from __future__ import annotations

import json
from unittest.mock import patch

import httpx
import pytest

from k_graph_saas.modules.knowledge.services import graph_intelligence
from test.performance import graph_bench
from test.performance.__main__ import build_parser, main


def test_offline_graph_bench_passes_and_writes_reports(tmp_path):
    """offline 并发压测在真实图谱算法上验证零错误、零隔离违规并生成双格式报告。"""
    out = tmp_path / "bench"
    exit_code = main(
        [
            "graph",
            "--mode",
            "offline",
            "--tenants",
            "4",
            "--nodes-per-tenant",
            "24",
            "--rounds",
            "2",
            "--concurrency",
            "4",
            "--output-dir",
            str(out),
        ]
    )
    assert exit_code == 0
    payload = json.loads((out / "graph_bench.json").read_text(encoding="utf-8"))
    markdown = (out / "graph_bench.md").read_text(encoding="utf-8")
    assert payload["passed"] is True
    assert payload["summary"]["total_ops"] == 4 * 2 * 3
    assert payload["summary"]["error_ops"] == 0
    assert payload["summary"]["cross_tenant_checked"] is True
    assert payload["summary"]["tenant_isolation_violations"] == 0
    assert payload["edge_invalidation_checks"] == {"tenants_checked": 4, "passed": True}
    assert set(payload["summary"]["operations"]) == {"dual_retrieve", "evolution", "insights"}
    assert "PASS" in markdown and "验证边界" in markdown


def test_offline_graph_bench_fails_on_injected_id_and_name_only_leaks(tmp_path):
    """负向案例：注入外租户 ID 泄漏或仅含实体名的 Markdown 泄漏时，均须按隔离违规失败。"""
    # 1. 直接验证仅含名称前缀的泄漏不会漏检
    leaked_name = graph_bench.detect_cross_tenant_leak(
        "tenant_000",
        {"tenant_000", "tenant_001"},
        {"fused_context_markdown": "## 检索结果\n- tenant_001_潮汐索引"},
    )
    assert leaked_name == ["tenant_001"]

    # 2. 在完整压测链路中向 tenant_000 的 dual_retrieve 注入仅名称泄漏并回读报告
    original_dual = graph_intelligence.compute_dual_retrieve

    def _leaking_dual(graph, request):
        res = original_dual(graph, request)
        if request.query.startswith("tenant_000"):
            res["fused_context_markdown"] += "\n- tenant_001_潮汐索引"
        return res

    out = tmp_path / "leak"
    with patch.object(graph_intelligence, "compute_dual_retrieve", side_effect=_leaking_dual):
        exit_code = main(
            [
                "graph",
                "--mode",
                "offline",
                "--tenants",
                "2",
                "--nodes-per-tenant",
                "16",
                "--rounds",
                "1",
                "--concurrency",
                "2",
                "--output-dir",
                str(out),
            ]
        )
    assert exit_code == 1
    payload = json.loads((out / "graph_bench.json").read_text(encoding="utf-8"))
    assert payload["passed"] is False
    assert payload["summary"]["tenant_isolation_violations"] == 1
    assert payload["summary"]["operations"]["dual_retrieve"]["isolation_violations"] == 1
    assert payload["failures"][0]["isolation_violation"] is True


def test_edge_drop_invalidation_uses_real_services_and_catches_broken_fixture():
    """负向案例：原始图谱已缺少目标边时，真实双层检索与演化服务校验必须判失败。"""
    fixture = graph_bench.build_tenant_fixture(0, 16)
    assert graph_bench.verify_edge_drop_invalidation(fixture)["passed"] is True

    broken = {
        **fixture,
        "current_graph": {
            "nodes": fixture["current_graph"]["nodes"],
            "edges": [edge for edge in fixture["current_graph"]["edges"] if edge["id"] != "tenant_000:e1"],
        },
    }
    check = graph_bench.verify_edge_drop_invalidation(broken)
    assert check["passed"] is False
    assert check["intact_has_edge"] is False


def test_live_graph_bench_enforces_all_three_endpoints_and_redacts_tokens(tmp_path):
    """live 模式核对三端点 JSON 契约与全端点跨租户 403 拒绝，且报告不泄露凭据。"""
    token_owner = {"secret_token_a": "kb/a", "secret_token_b": "kb/b"}

    def _handler(request: httpx.Request) -> httpx.Response:
        token = request.headers.get("authorization", "").removeprefix("Bearer ")
        allowed_kb = token_owner.get(token)
        kb_id = request.url.params.get("kb_id")
        if kb_id is None and "/research/" in request.url.path:
            raw_path = request.url.raw_path.decode("ascii")
            encoded_segment = raw_path.split("/research/")[1].split("/")[0]
            assert "%2F" in encoded_segment
            kb_id = encoded_segment.replace("%2F", "/")
        if allowed_kb != kb_id:
            return httpx.Response(403, json={"detail": "forbidden"})
        if request.url.path.endswith("/insights"):
            return httpx.Response(200, json={"summary": {"node_count": 2}})
        if request.url.path.endswith("/dual-retrieve"):
            return httpx.Response(200, json={"fused_entities": [{"id": "e1"}]})
        return httpx.Response(200, json={"timeline": []})

    transport = httpx.MockTransport(_handler)
    real_async_client = httpx.AsyncClient

    def _client_factory(*args, **kwargs):
        kwargs["transport"] = transport
        return real_async_client(*args, **kwargs)

    out = tmp_path / "live_ok"
    with patch.object(graph_bench.httpx, "AsyncClient", side_effect=_client_factory):
        exit_code = main(
            [
                "graph",
                "--mode",
                "live",
                "--base-url",
                "http://bench.local",
                "--tenant",
                "t_a:kb/a:secret_token_a",
                "--tenant",
                "t_b:kb/b:secret_token_b",
                "--rounds",
                "1",
                "--concurrency",
                "4",
                "--output-dir",
                str(out),
            ]
        )

    assert exit_code == 0
    json_text = (out / "graph_bench.json").read_text(encoding="utf-8")
    md_text = (out / "graph_bench.md").read_text(encoding="utf-8")
    report = json.loads(json_text)
    assert report["passed"] is True
    assert report["summary"]["cross_tenant_checked"] is True
    assert report["summary"]["tenant_isolation_violations"] == 0
    for op in ("insights", "dual_retrieve", "evolution"):
        assert report["summary"]["operations"][f"cross_tenant_deny:{op}"]["ok"] == 2
    for secret in ("secret_token_a", "secret_token_b"):
        assert secret not in json_text and secret not in md_text


@pytest.mark.asyncio
async def test_live_graph_bench_catches_insights_leak_html_200_and_separates_500_from_violation():
    """负向案例：insights 跨租户放行记隔离违规、HTML 200 判失败、500 仅记错误不误报违规。"""

    def _handler(request: httpx.Request) -> httpx.Response:
        token = request.headers.get("authorization", "").removeprefix("Bearer ")
        kb_id = request.url.params.get("kb_id")
        if request.url.path.endswith("/insights"):
            # 错误放行跨租户 insights
            return httpx.Response(200, json={"summary": {"leaked": True}})
        if request.url.path.endswith("/dual-retrieve"):
            # 错误返回 HTML 200（SPA fallback）
            if (token == "tok_a" and kb_id == "kb_a") or (token == "tok_b" and kb_id == "kb_b"):
                return httpx.Response(200, text="<html>index</html>", headers={"content-type": "text/html"})
            return httpx.Response(500, json={"detail": "internal error"})
        # evolution 正常隔离
        if (token == "tok_a" and "/kb_a/" in request.url.path) or (token == "tok_b" and "/kb_b/" in request.url.path):
            return httpx.Response(200, json={"timeline": []})
        return httpx.Response(403, json={"detail": "denied"})

    transport = httpx.MockTransport(_handler)
    real_async_client = httpx.AsyncClient

    def _client_factory(*args, **kwargs):
        kwargs["transport"] = transport
        return real_async_client(*args, **kwargs)

    args = build_parser().parse_args(
        [
            "graph",
            "--mode",
            "live",
            "--base-url",
            "http://bench.local",
            "--tenant",
            "t_a:kb_a:tok_a",
            "--tenant",
            "t_b:kb_b:tok_b",
            "--rounds",
            "1",
        ]
    )
    with patch.object(graph_bench.httpx, "AsyncClient", side_effect=_client_factory):
        report = await graph_bench.run_benchmark(args)

    assert report["passed"] is False
    ops = report["summary"]["operations"]
    assert ops["cross_tenant_deny:insights"]["isolation_violations"] == 2
    assert ops["cross_tenant_deny:dual_retrieve"]["errors"] == 2
    assert ops["cross_tenant_deny:dual_retrieve"]["isolation_violations"] == 0
    assert ops["dual_retrieve"]["errors"] == 2
    assert report["summary"]["tenant_isolation_violations"] == 2


def test_graph_bench_validates_live_inputs_urls_duplicates_and_ranges():
    """非法租户格式、重复 kb_id、含凭据 URL 与越界超时/节点数必须显式报错。"""
    with pytest.raises(ValueError, match="tenant_id:kb_id:token"):
        graph_bench.parse_tenant_spec("missing_token:kb_a")
    with pytest.raises(ValueError, match="内嵌用户名或密码"):
        graph_bench.validate_base_url("http://user:pass@bench.local:5050")
    with pytest.raises(ValueError, match="http:// 或 https://"):
        graph_bench.validate_base_url("file:///etc/passwd")
    with pytest.raises(SystemExit) as exc:
        build_parser().parse_args(["graph", "--nodes-per-tenant", "4"])
    assert exc.value.code == 2
    with pytest.raises(SystemExit) as exc_t:
        build_parser().parse_args(["graph", "--timeout", "0"])
    assert exc_t.value.code == 2

    dup_args = build_parser().parse_args(
        [
            "graph",
            "--mode",
            "live",
            "--base-url",
            "http://bench.local",
            "--tenant",
            "t_a:same_kb:tok_a",
            "--tenant",
            "t_b:same_kb:tok_b",
        ]
    )
    with pytest.raises(ValueError, match="重复的 kb_id"):
        graph_bench.main(dup_args)
