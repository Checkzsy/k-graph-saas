# 多租户图谱压测、时间轴实时刷新回归与标准 MCP 适配

状态：implemented
类型：feature
Owner：backend/test/performance/graph_bench.py

## 问题

现有性能入口覆盖了对话并发矩阵与沙盒执行负载，但缺少针对多租户知识图谱洞察、双层检索与时序演化并发隔离的可复算压测命令；前端缺少时间轴播放期间实时图刷新的自动化组件回归测试；`@k-graph-saas/dsh-plugin` 内的 13 个图谱与研究工具仅限 DeepSeek Harness 宿主管线使用，外部多智能体框架（Agno、OpenClaw、Hermes-Agent、Pi、Claude Code 等）无法通过标准 MCP 协议直接复用。

## 决策

### 实现方案

1. **多租户图谱压测子命令（`backend/test/performance/graph_bench.py`）**：接入统一性能入口 `python -m backend.test.performance graph`（延迟导入图谱服务以保持 CLI 帮助命令轻量）。`offline` 模式在进程内构造含双社区、桥梁实体、多跳关系与历史冲突帧的多租户夹具，并发调用真实的 `compute_graph_insights`、`compute_dual_retrieve` 与 `compute_temporal_evolution`，同时通过真实双层检索与演化服务验证删边后本地三元组消失及失效关系检出，并扫描输出 JSON 与 Markdown 确认零外租户 ID/名称前缀泄漏。`live` 模式校验 `http(s)` 无凭据 `--base-url` 与唯一 `tenant_id`/`kb_id`，并发请求 `/api/graph/insights`、`/api/graph/dual-retrieve` 与 `/api/knowledge/research/{kb_id}/evolution`，核对响应 JSON 业务字段，并对全部三个端点执行跨租户拒绝探测（仅 401/403/404 通过，2xx 记为隔离违规，5xx 记为服务端错误），输出报告脱敏且不写入凭据。
2. **播放期实时图刷新前端回归（`frontend/test/unit/graphHistoryPlayback.test.js`）**：通过现有 `createTestServer` 与 Vue 自定义 renderer 挂载真实 `KnowledgeGraphSection.vue` 与 `GraphHistory.vue` 组件并检查模板绑定，验证 5000ms 构图状态轮询收尾自动触发实时图刷新及手动刷新期间时间轴保持打开与持续回放，同时覆盖切库、文件筛选、失活、切后台、手动 seek 与令牌变更时的同步关闭、请求中止和晚到响应丢弃。
3. **标准 MCP stdio 适配（`packages/dsh-plugin/src/mcp/stdio-server.js`）**：直接复用 `KGraphConfigStore`、`KGraphClient` 与 `createKGraphTools`，在 `packages/dsh-plugin` 中构建零外部运行时依赖的 `lib/mcp.js`（bin `k-graph-saas-mcp`，按 `realpathSync` 兼容软链入口），按 JSON-RPC 2.0 实现 `initialize`、`notifications/initialized`、`ping`、`tools/list` 与 `tools/call`。MCP 进程启用 `envOverridesPersisted: true`，优先使用显式传入的 `KGRAPH_*` 环境变量并在未设置时回退到 `$DSH_HOME/k-graph-saas.json`；队列异常隔离返回 `-32603` 不阻塞后续请求，错误输出统一脱敏 Bearer 与 `yxkey_` 凭据。

## 替代方案

在仓库根目录另建独立压测脚本会分裂 `backend/test/performance` 统一入口；为外部 Agent 新建独立包并复制 13 个工具与 HTTP 客户端会造成接口与鉴权逻辑漂移；仅靠纯函数单测无法覆盖 `KnowledgeGraphSection` 与 `GraphHistory` 的响应式 watcher 交互边界。

## 后果

- `python -m backend.test.performance graph` 的 `offline` 模式可直接用于无外网、无密钥的本地与 CI 回归；该模式不替代真实 PostgreSQL/Neo4j/Milvus 存储 I/O、真实付费外部模型供应商或 Linux/KVM Cube 节点压测。
- `lib/mcp.js` 与 `lib/index.js` 共享同一份 13 工具定义与凭据存储；`dsh` Web UI 继续保持持久化优先，独立 MCP 进程允许外部 Agent 按实例覆盖环境变量。
- 涉及前端时间轴组件的真实浏览器像素视觉回归仍需按[测试规范](../../testing-guidelines.md#界面截图回归)在真实页面执行。

## 验证

- 后端性能单测与离线压测（含名称/ID 泄漏注入、删边失效、live 三端点跨租户放行、HTML 200 与 500 区分负向案例）：`(cd backend && uv run --no-sync --group test pytest test/unit/performance -q)` 与 `python -m backend.test.performance graph --tenants 12 --nodes-per-tenant 60 --rounds 5 --concurrency 12`。
- 前端回归与质量门禁：`frontend` 下执行 `pnpm run lint:check`、`pnpm run test:unit` 与 `pnpm run build`。
- MCP 协议与软链子进程验证：`packages/dsh-plugin` 下执行 `npm run build` 与 `npm test`（含 `tests/mcp-server.test.mjs` 的环境变量优先级、队列异常恢复、凭据脱敏与软链 bin 校验）。
- 工程契约检查：`python3 scripts/ci/verify_engineering_contracts.py` 与 `python3 -m unittest scripts.ci.test_verify_engineering_contracts`。
- 未在本次变更环境直接运行（`Not run`）：针对运行中 Compose 拓扑的 `graph --mode live`、真实付费外部模型供应商探针（`real-provider-probe.yml`）与 Linux/KVM Cube 硬件探针（`cube-hosted-probe.yml`）。
