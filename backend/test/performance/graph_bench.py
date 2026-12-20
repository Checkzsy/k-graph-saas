"""多租户知识图谱洞察、双层检索与时序演化并发压测及隔离校验。"""

from __future__ import annotations

import argparse
import asyncio
import json
import math
import time
from dataclasses import dataclass, field
from datetime import UTC, datetime
from pathlib import Path
from typing import Any
from urllib.parse import quote, urlsplit

import httpx


@dataclass(frozen=True)
class TenantSpec:
    """定义在线压测模式下的单个租户凭据与知识库目标。"""

    tenant_id: str
    kb_id: str
    token: str = field(repr=False)


@dataclass(frozen=True)
class SampleRecord:
    """保存单次压测操作的延迟、成功状态与隔离违规计数。"""

    tenant_id: str
    operation: str
    latency_ms: float
    ok: bool
    isolation_violation: bool = False
    error: str | None = None


def add_arguments(parser: argparse.ArgumentParser) -> None:
    """注册多租户图谱并发压测子命令参数。"""
    parser.add_argument(
        "--mode",
        choices=("offline", "live"),
        default="offline",
        help="offline 在进程内压测真实图谱算法与多租户隔离；live 压测运行中 API 与跨租户拒绝边界",
    )
    parser.add_argument("--tenants", type=_parse_positive_int, default=8, help="offline 模式租户数（默认 8）")
    parser.add_argument(
        "--nodes-per-tenant",
        type=_parse_nodes_per_tenant,
        default=48,
        help="offline 模式每租户实体数，至少 12（默认 48）",
    )
    parser.add_argument("--rounds", type=_parse_positive_int, default=4, help="每租户压测轮数（默认 4）")
    parser.add_argument("--concurrency", type=_parse_positive_int, default=8, help="最大并发协程数（默认 8）")
    parser.add_argument("--base-url", default="", help="live 模式 API 地址，例如 http://127.0.0.1:5050")
    parser.add_argument(
        "--tenant",
        action="append",
        default=[],
        help="live 模式租户配置，格式 tenant_id:kb_id:token，可重复传入多个租户",
    )
    parser.add_argument("--timeout", type=_parse_timeout, default=30.0, help="live 模式单次 HTTP 超时秒数")
    parser.add_argument("--output-dir", type=Path, default=None, help="可选输出目录，写入 graph_bench.json 和 graph_bench.md")


def main(args: argparse.Namespace) -> int:
    """执行图谱压测，按隔离与零错误门禁返回退出码。"""
    report = asyncio.run(run_benchmark(args))
    if args.output_dir is not None:
        args.output_dir.mkdir(parents=True, exist_ok=True)
        (args.output_dir / "graph_bench.json").write_text(
            json.dumps(report, ensure_ascii=False, indent=2) + "\n",
            encoding="utf-8",
        )
        (args.output_dir / "graph_bench.md").write_text(render_markdown(report), encoding="utf-8")
    print(json.dumps(report["summary"], ensure_ascii=False, indent=2))
    return 0 if report["passed"] else 1


async def run_benchmark(args: argparse.Namespace) -> dict[str, Any]:
    """根据所选模式调度 offline 或 live 多租户图谱并发压测。"""
    if args.mode == "live":
        return await _run_live_benchmark(args)
    return await _run_offline_benchmark(args)


def build_tenant_fixture(tenant_index: int, nodes_per_tenant: int) -> dict[str, Any]:
    """构造含双社区、桥梁实体、多跳关系与历史冲突帧的租户图谱夹具。"""
    tenant_id = f"tenant_{tenant_index:03d}"
    prefix = f"{tenant_id}:"
    nodes: list[dict[str, Any]] = [
        {"id": f"{prefix}svc_index", "name": f"{tenant_id}_潮汐索引", "type": "Service"},
        {"id": f"{prefix}sync_relay", "name": f"{tenant_id}_河口同步", "type": "Pipeline"},
        {"id": f"{prefix}board_view", "name": f"{tenant_id}_岸线看板", "type": "Product"},
        {"id": f"{prefix}client_org", "name": f"{tenant_id}_白鹭物流", "type": "Customer"},
        {"id": f"{prefix}owner_team", "name": f"{tenant_id}_检索平台组", "type": "Team"},
        {"id": f"{prefix}warehouse_unlinked", "name": f"{tenant_id}_北湾库存", "type": "Service"},
    ]
    edges: list[dict[str, Any]] = [
        {"id": f"{prefix}e1", "source_id": f"{prefix}svc_index", "target_id": f"{prefix}sync_relay", "type": "FEEDS"},
        {"id": f"{prefix}e2", "source_id": f"{prefix}sync_relay", "target_id": f"{prefix}board_view", "type": "FEEDS"},
        {"id": f"{prefix}e3", "source_id": f"{prefix}board_view", "target_id": f"{prefix}client_org", "type": "DELIVERS_TO"},
        {"id": f"{prefix}e4", "source_id": f"{prefix}svc_index", "target_id": f"{prefix}owner_team", "type": "OWNED_BY"},
    ]

    remaining = max(0, nodes_per_tenant - len(nodes))
    half = remaining // 2
    for idx in range(remaining):
        community = "alpha" if idx < half else "beta"
        node_id = f"{prefix}{community}_{idx}"
        nodes.append({"id": node_id, "name": f"{tenant_id}_{community}_节点{idx}", "type": f"Domain_{community}"})
        if idx > 0 and ((idx < half) or (idx > half)):
            prev_id = f"{prefix}{community}_{idx - 1}"
            edges.append({"id": f"{prefix}link_{idx}", "source_id": prev_id, "target_id": node_id, "type": "DEPENDS_ON"})
        if idx == 0:
            edges.append({"id": f"{prefix}anchor_a", "source_id": f"{prefix}svc_index", "target_id": node_id, "type": "MONITORS"})
        if idx == half and remaining > 1:
            edges.append(
                {
                    "id": f"{prefix}bridge_ab",
                    "source_id": f"{prefix}alpha_{max(0, half - 1)}",
                    "target_id": node_id,
                    "type": "BRIDGES",
                }
            )

    # 历史基线帧保留不同关系名与旧指向，用于校验冲突雷达（relation_mutation + target_drift）。
    baseline_nodes = [
        *nodes,
        {"id": f"{prefix}legacy_client", "name": f"{tenant_id}_旧岸物流", "type": "Customer"},
    ]
    baseline_edges = [
        {"id": f"{prefix}e1_old", "source_id": f"{prefix}svc_index", "target_id": f"{prefix}sync_relay", "type": "SYNC_LEGACY"},
        {"id": f"{prefix}e2", "source_id": f"{prefix}sync_relay", "target_id": f"{prefix}board_view", "type": "FEEDS"},
        {"id": f"{prefix}e3_old", "source_id": f"{prefix}board_view", "target_id": f"{prefix}legacy_client", "type": "DELIVERS_TO"},
        *edges[3:],
    ]

    return {
        "tenant_id": tenant_id,
        "prefix": prefix,
        "query": f"{tenant_id}_潮汐索引",
        "current_graph": {"nodes": nodes, "edges": edges},
        "baseline_frame": {
            "id": tenant_index * 10 + 1,
            "title": f"{tenant_id} 基线快照",
            "captured_at": "2026-12-18T00:00:00+00:00",
            "graph": {"nodes": baseline_nodes, "edges": baseline_edges},
        },
    }


def detect_cross_tenant_leak(tenant_id: str, all_tenant_ids: set[str], payload: Any) -> list[str]:
    """扫描结构化输出与 Markdown 摘要中是否出现任何外租户 ID 或名称前缀。"""
    serialized = json.dumps(payload, ensure_ascii=False)
    leaked: list[str] = []
    for other_id in sorted(all_tenant_ids):
        if not other_id or other_id == tenant_id:
            continue
        if f"{other_id}:" in serialized or f"{other_id}_" in serialized:
            leaked.append(other_id)
    return leaked


def verify_edge_drop_invalidation(fixture: dict[str, Any]) -> dict[str, Any]:
    """通过真实双层检索与演化服务验证删边后本地三元组消失且时序演化检出失效关系。"""
    dual_req_cls, _, compute_dual_retrieve, compute_temporal_evolution = _load_graph_intelligence()
    prefix = fixture["prefix"]
    graph = fixture["current_graph"]
    drop_edge_id = f"{prefix}e1"

    req = dual_req_cls(query=fixture["query"], mode="local", max_entities=12, max_communities=5, max_hops=2)
    intact_dual = compute_dual_retrieve(graph, req)
    intact_has_edge = any(
        t["source_id"] == f"{prefix}svc_index" and t["relation"] == "FEEDS" and t["target_id"] == f"{prefix}sync_relay"
        for t in intact_dual["local_triples"]
    )

    reduced_graph = {
        "nodes": graph["nodes"],
        "edges": [edge for edge in graph["edges"] if edge["id"] != drop_edge_id],
    }
    reduced_dual = compute_dual_retrieve(reduced_graph, req)
    reduced_dropped_edge = not any(
        t["source_id"] == f"{prefix}svc_index" and t["relation"] == "FEEDS" and t["target_id"] == f"{prefix}sync_relay"
        for t in reduced_dual["local_triples"]
    )

    evo = compute_temporal_evolution(
        reduced_graph,
        [{"id": 1, "title": "完整快照", "captured_at": "2026-12-18T00:00:00+00:00", "graph": graph}],
    )
    evo_detected_invalidation = any(
        rel["source_id"] == f"{prefix}svc_index" and rel["relation"] == "FEEDS" and rel["target_id"] == f"{prefix}sync_relay"
        for rel in evo["invalidated_relations"]
    )

    passed = intact_has_edge and reduced_dropped_edge and evo_detected_invalidation
    return {
        "tenant_id": fixture["tenant_id"],
        "intact_has_edge": intact_has_edge,
        "reduced_dropped_edge": reduced_dropped_edge,
        "evo_detected_invalidation": evo_detected_invalidation,
        "passed": passed,
    }


def validate_base_url(raw: str) -> str:
    """校验 live 模式 API 地址为 http(s) 且不包含内嵌凭据。"""
    url = raw.strip().rstrip("/")
    if not url:
        raise ValueError("live 模式必须提供 --base-url")
    parsed = urlsplit(url)
    if parsed.scheme not in {"http", "https"} or not parsed.netloc:
        raise ValueError("live 模式 --base-url 必须是合法的 http:// 或 https:// 地址")
    if parsed.username or parsed.password:
        raise ValueError("live 模式 --base-url 不得包含内嵌用户名或密码")
    return url


def parse_tenant_spec(raw: str) -> TenantSpec:
    """解析 live 模式租户参数 tenant_id:kb_id:token，拒绝缺段或空白值。"""
    parts = raw.split(":", 2)
    if len(parts) != 3 or not all(part.strip() for part in parts):
        raise ValueError("live 模式 --tenant 必须使用 tenant_id:kb_id:token 格式且各段非空")
    return TenantSpec(tenant_id=parts[0].strip(), kb_id=parts[1].strip(), token=parts[2].strip())


def summarize_samples(samples: list[SampleRecord], elapsed_s: float, *, cross_tenant_checked: bool) -> dict[str, Any]:
    """按操作维度与全局维度汇总延迟分位、吞吐、失败率与隔离违规。"""
    by_op: dict[str, list[SampleRecord]] = {}
    for sample in samples:
        by_op.setdefault(sample.operation, []).append(sample)

    operations = {}
    for op_name, items in sorted(by_op.items()):
        ok_latencies = sorted(item.latency_ms for item in items if item.ok)
        operations[op_name] = {
            "count": len(items),
            "ok": sum(1 for item in items if item.ok),
            "errors": sum(1 for item in items if not item.ok),
            "isolation_violations": sum(1 for item in items if item.isolation_violation),
            "p50_ms": _percentile(ok_latencies, 50),
            "p95_ms": _percentile(ok_latencies, 95),
            "p99_ms": _percentile(ok_latencies, 99),
        }

    all_ok = sorted(item.latency_ms for item in samples if item.ok)
    total = len(samples)
    ok_count = len(all_ok)
    violations = sum(1 for item in samples if item.isolation_violation)
    return {
        "total_ops": total,
        "ok_ops": ok_count,
        "error_ops": total - ok_count,
        "cross_tenant_checked": cross_tenant_checked,
        "tenant_isolation_violations": violations,
        "elapsed_s": round(elapsed_s, 4),
        "qps": round(ok_count / max(elapsed_s, 1e-6), 2),
        "p50_ms": _percentile(all_ok, 50),
        "p95_ms": _percentile(all_ok, 95),
        "p99_ms": _percentile(all_ok, 99),
        "operations": operations,
    }


def render_markdown(report: dict[str, Any]) -> str:
    """渲染可审阅的 Markdown 压测摘要并显式标注验证边界。"""
    summary = report["summary"]
    cross_note = "已校验" if summary["cross_tenant_checked"] else "未校验（仅单租户）"
    lines = [
        "# 多租户知识图谱并发压测报告",
        "",
        f"- 模式：`{report['mode']}`",
        f"- 时间：`{report['generated_at']}`",
        f"- 配置：租户 `{report['config']['tenants']}` · 并发 `{report['config']['concurrency']}` · 轮数 `{report['config']['rounds']}`",
        (
            f"- 结论：`{'PASS' if report['passed'] else 'FAIL'}`"
            f"（吞吐 `{summary['qps']} ops/s`，P50 `{summary['p50_ms']} ms`，"
            f"P95 `{summary['p95_ms']} ms`，P99 `{summary['p99_ms']} ms`，"
            f"跨租户隔离：{cross_note}，违规 `{summary['tenant_isolation_violations']}`）"
        ),
        "",
        "| 操作 | 次数 | 成功 | 失败 | 隔离违规 | P50 (ms) | P95 (ms) | P99 (ms) |",
        "|---|---:|---:|---:|---:|---:|---:|---:|",
    ]
    for op_name, stats in summary["operations"].items():
        lines.append(
            f"| `{op_name}` | {stats['count']} | {stats['ok']} | {stats['errors']} | "
            f"{stats['isolation_violations']} | {stats['p50_ms']} | {stats['p95_ms']} | {stats['p99_ms']} |"
        )
    lines.extend(["", "## 验证边界", ""])
    for note in report["boundary_notes"]:
        lines.append(f"- {note}")
    return "\n".join(lines) + "\n"


async def _run_offline_benchmark(args: argparse.Namespace) -> dict[str, Any]:
    """并发压测真实图谱洞察、双层检索与演化冲突算法，并核对隔离与删边失效行为。"""
    dual_req_cls, compute_graph_insights, compute_dual_retrieve, compute_temporal_evolution = _load_graph_intelligence()
    fixtures = [build_tenant_fixture(idx, args.nodes_per_tenant) for idx in range(args.tenants)]
    all_tenant_ids = {item["tenant_id"] for item in fixtures}
    semaphore = asyncio.Semaphore(args.concurrency)

    async def _run_op(fixture: dict[str, Any], op_name: str) -> SampleRecord:
        async with semaphore:
            started = time.perf_counter()
            try:
                if op_name == "insights":
                    payload = await asyncio.to_thread(compute_graph_insights, fixture["current_graph"])
                    if payload["summary"]["node_count"] != len(fixture["current_graph"]["nodes"]):
                        raise RuntimeError("节点统计与租户图谱不一致")
                elif op_name == "dual_retrieve":
                    request = dual_req_cls(query=fixture["query"], mode="hybrid", max_entities=12, max_communities=5, max_hops=2)
                    payload = await asyncio.to_thread(compute_dual_retrieve, fixture["current_graph"], request)
                    if not payload["fused_entities"]:
                        raise RuntimeError("双层检索未命中本租户实体")
                else:
                    payload = await asyncio.to_thread(
                        compute_temporal_evolution,
                        fixture["current_graph"],
                        [fixture["baseline_frame"]],
                    )
                    kinds = {conflict["kind"] for conflict in payload["fact_conflicts"]}
                    if not {"relation_mutation", "target_drift"}.issubset(kinds):
                        raise RuntimeError(f"冲突雷达漏检：{kinds}")
                leaked = detect_cross_tenant_leak(fixture["tenant_id"], all_tenant_ids, payload)
                elapsed_ms = round((time.perf_counter() - started) * 1000, 3)
                return SampleRecord(
                    tenant_id=fixture["tenant_id"],
                    operation=op_name,
                    latency_ms=elapsed_ms,
                    ok=not leaked,
                    isolation_violation=bool(leaked),
                    error=f"跨租户泄漏: {leaked}" if leaked else None,
                )
            except Exception as exc:
                elapsed_ms = round((time.perf_counter() - started) * 1000, 3)
                return SampleRecord(
                    tenant_id=fixture["tenant_id"],
                    operation=op_name,
                    latency_ms=elapsed_ms,
                    ok=False,
                    error=f"{type(exc).__name__}: {exc}",
                )

    t0 = time.perf_counter()
    tasks = [
        _run_op(fixture, op_name)
        for _ in range(args.rounds)
        for fixture in fixtures
        for op_name in ("insights", "dual_retrieve", "evolution")
    ]
    samples = list(await asyncio.gather(*tasks))
    elapsed_s = time.perf_counter() - t0

    invalidation_results = [verify_edge_drop_invalidation(fixture) for fixture in fixtures]
    summary = summarize_samples(samples, elapsed_s, cross_tenant_checked=args.tenants >= 2)
    invalidation_ok = all(item["passed"] for item in invalidation_results)
    passed = summary["error_ops"] == 0 and summary["tenant_isolation_violations"] == 0 and invalidation_ok

    return {
        "mode": "offline",
        "generated_at": datetime.now(UTC).isoformat(),
        "config": {
            "tenants": args.tenants,
            "nodes_per_tenant": args.nodes_per_tenant,
            "rounds": args.rounds,
            "concurrency": args.concurrency,
        },
        "summary": summary,
        "edge_invalidation_checks": {
            "tenants_checked": len(invalidation_results),
            "passed": invalidation_ok,
        },
        "failures": _collect_failures(samples),
        "passed": passed,
        "boundary_notes": [
            "offline 模式在进程内并发执行真实 graph_intelligence 算法，校验多租户输出零外租户 ID/名称泄漏、双层检索命中与删边失效检出。",
            "offline 模式不替代真实 PostgreSQL/Neo4j/Milvus I/O、真实外部 LLM 供应商或 Linux/KVM Cube 硬件节点压测。",
        ],
    }


async def _run_live_benchmark(args: argparse.Namespace) -> dict[str, Any]:
    """对运行中的 k-graph-saas API 执行多租户并发请求、响应契约核对与全端点跨租户拒绝探测。"""
    base_url = validate_base_url(args.base_url)
    if not args.tenant:
        raise ValueError("live 模式至少提供一个 --tenant tenant_id:kb_id:token")
    tenants = [parse_tenant_spec(raw) for raw in args.tenant]
    if len({t.tenant_id for t in tenants}) != len(tenants):
        raise ValueError("live 模式 --tenant 中存在重复的 tenant_id")
    if len({t.kb_id for t in tenants}) != len(tenants):
        raise ValueError("live 模式 --tenant 中存在重复的 kb_id，跨租户探测需要不同知识库")

    tokens_to_redact = [t.token for t in tenants]
    semaphore = asyncio.Semaphore(args.concurrency)

    async def _call(client: httpx.AsyncClient, tenant: TenantSpec, op_name: str) -> SampleRecord:
        headers = {"Authorization": f"Bearer {tenant.token}"}
        async with semaphore:
            started = time.perf_counter()
            try:
                resp = await _send_graph_request(client, base_url, tenant.kb_id, op_name, headers)
                elapsed_ms = round((time.perf_counter() - started) * 1000, 3)
                err = _validate_live_response(op_name, resp)
                return SampleRecord(
                    tenant_id=tenant.tenant_id,
                    operation=op_name,
                    latency_ms=elapsed_ms,
                    ok=err is None,
                    error=_redact_tokens(err, tokens_to_redact) if err else None,
                )
            except Exception as exc:
                elapsed_ms = round((time.perf_counter() - started) * 1000, 3)
                return SampleRecord(
                    tenant_id=tenant.tenant_id,
                    operation=op_name,
                    latency_ms=elapsed_ms,
                    ok=False,
                    error=_redact_tokens(f"{type(exc).__name__}: {exc}", tokens_to_redact),
                )

    async def _cross_tenant_probe(
        client: httpx.AsyncClient,
        actor: TenantSpec,
        victim: TenantSpec,
        op_name: str,
    ) -> SampleRecord:
        headers = {"Authorization": f"Bearer {actor.token}"}
        probe_op = f"cross_tenant_deny:{op_name}"
        async with semaphore:
            started = time.perf_counter()
            try:
                resp = await _send_graph_request(client, base_url, victim.kb_id, op_name, headers)
                elapsed_ms = round((time.perf_counter() - started) * 1000, 3)
                if resp.status_code in {401, 403, 404}:
                    return SampleRecord(tenant_id=actor.tenant_id, operation=probe_op, latency_ms=elapsed_ms, ok=True)
                if 200 <= resp.status_code < 300:
                    return SampleRecord(
                        tenant_id=actor.tenant_id,
                        operation=probe_op,
                        latency_ms=elapsed_ms,
                        ok=False,
                        isolation_violation=True,
                        error=f"跨租户访问未被拒绝: HTTP {resp.status_code}",
                    )
                return SampleRecord(
                    tenant_id=actor.tenant_id,
                    operation=probe_op,
                    latency_ms=elapsed_ms,
                    ok=False,
                    isolation_violation=False,
                    error=f"跨租户探测返回非预期状态: HTTP {resp.status_code}",
                )
            except Exception as exc:
                elapsed_ms = round((time.perf_counter() - started) * 1000, 3)
                return SampleRecord(
                    tenant_id=actor.tenant_id,
                    operation=probe_op,
                    latency_ms=elapsed_ms,
                    ok=False,
                    error=_redact_tokens(f"{type(exc).__name__}: {exc}", tokens_to_redact),
                )

    t0 = time.perf_counter()
    async with httpx.AsyncClient(timeout=args.timeout, trust_env=False) as client:
        tasks = [
            _call(client, tenant, op_name)
            for _ in range(args.rounds)
            for tenant in tenants
            for op_name in ("insights", "dual_retrieve", "evolution")
        ]
        if len(tenants) >= 2:
            for idx, actor in enumerate(tenants):
                victim = tenants[(idx + 1) % len(tenants)]
                for op_name in ("insights", "dual_retrieve", "evolution"):
                    tasks.append(_cross_tenant_probe(client, actor, victim, op_name))
        samples = list(await asyncio.gather(*tasks))
    elapsed_s = time.perf_counter() - t0

    summary = summarize_samples(samples, elapsed_s, cross_tenant_checked=len(tenants) >= 2)
    passed = summary["error_ops"] == 0 and summary["tenant_isolation_violations"] == 0
    return {
        "mode": "live",
        "generated_at": datetime.now(UTC).isoformat(),
        "config": {
            "base_url": base_url,
            "tenants": len(tenants),
            "rounds": args.rounds,
            "concurrency": args.concurrency,
        },
        "summary": summary,
        "failures": _collect_failures(samples),
        "passed": passed,
        "boundary_notes": [
            (
                "live 模式直接通过真实 HTTP 与租户凭据压测 /api/graph/insights、"
                "/api/graph/dual-retrieve 与 /api/knowledge/research/{kb_id}/evolution，"
                "并核对响应 JSON 契约字段。"
            ),
            (
                "多租户输入时对全部三个端点执行跨租户拒绝探测"
                "（仅 401/403/404 通过，2xx 记为隔离违规，5xx 记为服务端错误）；"
                "凭据不写入输出报告。"
            ),
        ],
    }


async def _send_graph_request(
    client: httpx.AsyncClient,
    base_url: str,
    kb_id: str,
    op_name: str,
    headers: dict[str, str],
) -> httpx.Response:
    """向对应的图谱或研究演化端点发送真实 HTTP 请求。"""
    if op_name == "insights":
        return await client.get(f"{base_url}/api/graph/insights", params={"kb_id": kb_id}, headers=headers)
    if op_name == "dual_retrieve":
        return await client.post(
            f"{base_url}/api/graph/dual-retrieve",
            params={"kb_id": kb_id},
            json={"query": "知识图谱", "mode": "hybrid", "max_entities": 12, "max_communities": 5, "max_hops": 2},
            headers=headers,
        )
    encoded_kb = quote(kb_id, safe="")
    return await client.get(f"{base_url}/api/knowledge/research/{encoded_kb}/evolution", headers=headers)


def _validate_live_response(op_name: str, response: httpx.Response) -> str | None:
    """核对 HTTP 200 及最小 JSON 业务契约键，避免把 HTML 回退误判为成功。"""
    if response.status_code != 200:
        return f"HTTP {response.status_code}"
    try:
        body = response.json()
    except ValueError:
        return "响应不是合法 JSON"
    if not isinstance(body, dict):
        return "响应体不是 JSON 对象"
    required_key = {"insights": "summary", "dual_retrieve": "fused_entities", "evolution": "timeline"}[op_name]
    if required_key not in body:
        return f"响应缺少业务字段 {required_key}"
    return None


def _load_graph_intelligence():
    """延迟加载图谱智能服务，避免 --help 子命令触发后端 ORM 初始化。"""
    from k_graph_saas.modules.knowledge.services.graph_intelligence import (
        DualRetrieveRequest,
        compute_dual_retrieve,
        compute_graph_insights,
        compute_temporal_evolution,
    )

    return DualRetrieveRequest, compute_graph_insights, compute_dual_retrieve, compute_temporal_evolution


def _collect_failures(samples: list[SampleRecord], limit: int = 20) -> list[dict[str, Any]]:
    """保留脱敏后的失败摘要便于诊断。"""
    return [
        {
            "tenant_id": s.tenant_id,
            "operation": s.operation,
            "isolation_violation": s.isolation_violation,
            "error": s.error,
        }
        for s in samples
        if not s.ok
    ][:limit]


def _redact_tokens(message: str, tokens: list[str]) -> str:
    """清除错误文本中的凭据片段。"""
    cleaned = message
    for token in tokens:
        if token and len(token) >= 6:
            cleaned = cleaned.replace(token, "[REDACTED]")
    return cleaned


def _percentile(sorted_values: list[float], pct: float) -> float | None:
    """按线性近邻索引计算已排序延迟分位，空列表返回 None。"""
    if not sorted_values:
        return None
    rank = max(0, min(len(sorted_values) - 1, math.ceil((pct / 100.0) * len(sorted_values)) - 1))
    return round(sorted_values[rank], 3)


def _parse_positive_int(raw: str) -> int:
    """校验正整数参数。"""
    try:
        value = int(raw)
    except ValueError as exc:
        raise argparse.ArgumentTypeError("必须是整数") from exc
    if value < 1 or value > 500:
        raise argparse.ArgumentTypeError("必须在 1 到 500 之间")
    return value


def _parse_nodes_per_tenant(raw: str) -> int:
    """校验单租户节点规模，至少覆盖双社区与关系演化基线。"""
    try:
        value = int(raw)
    except ValueError as exc:
        raise argparse.ArgumentTypeError("必须是整数") from exc
    if value < 12 or value > 2000:
        raise argparse.ArgumentTypeError("每租户节点数必须在 12 到 2000 之间")
    return value


def _parse_timeout(raw: str) -> float:
    """校验有限正数超时。"""
    try:
        value = float(raw)
    except ValueError as exc:
        raise argparse.ArgumentTypeError("超时必须是数值") from exc
    if not math.isfinite(value) or value <= 0 or value > 600:
        raise argparse.ArgumentTypeError("超时必须在 (0, 600] 秒范围内")
    return value
