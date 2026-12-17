# k-graph-saas · Knowledge Graph SaaS

Maintained by [kris](https://github.com/KrisWuli006) · [中文](README.md) · Upstream baseline: [xerrors/Yuxi](https://github.com/xerrors/Yuxi) (`2e8b436`, MIT License; see [Upstream Baseline and Additions](#upstream-baseline-and-additions))

k-graph-saas is a self-hosted, multi-tenant knowledge graph SaaS. It turns documents into an entity/relation graph: upload files, let an LLM extract entities and relations, index them in Neo4j plus Milvus, and query the result through vector entry points with graph expansion — with per-tenant isolation for knowledge bases, graphs and permissions.

[![License](https://img.shields.io/github/license/KrisWuli006/k-graph-saas.svg?logo=github)](LICENSE)
[![Docker](https://img.shields.io/badge/Docker-2496ED?style=flat&logo=docker&logoColor=ffffff)](docker-compose.yml)
[![Python](https://img.shields.io/badge/Python-3.12%20%7C%203.13-3776AB?logo=python&logoColor=white)](backend/pyproject.toml)
[![Vue](https://img.shields.io/badge/Vue-3-42B883?logo=vuedotjs&logoColor=white)](frontend/package.json)

![k-graph-saas home](docs/public/showcase/home.png)

<details>
<summary><strong>Sign in, start a conversation and open a graph</strong></summary>

![Sign in](docs/public/showcase/login.png)

Choose an editable prompt. Nothing is sent until you confirm in the conversation. Outside an editor, press <kbd>⌘</kbd> / <kbd>Ctrl</kbd> + <kbd>K</kbd> to search conversations and workspace files.

![New conversation and starter prompts](docs/public/showcase/start.png)

Open the graph directly from a readable local knowledge base. Use the controls at the bottom left to zoom or fit the graph to the canvas.

![Knowledge base graph shortcut](docs/public/showcase/catalog.png)

</details>

## What k-graph-saas Can Do

k-graph-saas is built for teams that need control over their data, models, and permissions:

- **Build knowledge-based Q&A**: Upload documents, parse and chunk them, build vector indexes, and let agents answer questions using retrieved content.
- **Execute multi-step tasks**: Combine tools, MCP, Skills, sub-agents, and sandboxes to produce previewable, downloadable files.
- **Connect knowledge graphs**: Extract entities and relationships from document chunks in Milvus knowledge bases, store them in Neo4j, and use them in retrieval.
- **Manage team access**: Control access to knowledge bases, agents, Skills, and models by user, department, and sharing scope.
- **Compare execution quality**: Evaluate knowledge base retrieval results. Complete agent evaluation can be built through the Public API; see [agent evaluation](docs/agents/agent-evaluation.md).

## Tech Stack

| Layer | Technologies |
| --- | --- |
| Frontend | Vue 3 · Vite · Ant Design · G6 |
| Backend | FastAPI · LangGraph · ARQ worker |
| Storage | PostgreSQL · Redis · MinIO · Milvus · Neo4j |
| Document processing | MinerU · PaddleOCR · RapidOCR |
| Deployment | Docker Compose |

## Quick Start

> Upgrading an existing instance? This branch requires business v2 and knowledge v3. Back up first and follow the [explicit migration steps](docs/advanced/deployment.md#专题研究表升级). Startup does not upgrade existing databases.

k-graph-saas starts with Docker Compose and the Container sandbox by default. Each agent run uses a temporary container while workspace files persist. No separate KVM node is required.

### Prerequisites

Install Git, [Docker Engine](https://docs.docker.com/get-docker/), and Docker Compose v2, and prepare a working LLM API. On macOS or Windows, use Docker Desktop in Linux container mode and allow access to the project directory.

This guide describes the current `k-graph-saas` main branch, evolved from the Yuxi 0.8 architecture. It requires a fresh deployment with separate data directories and provides no automatic upgrade of older databases, indexes, or file layouts. See the [upstream 0.8.0 baseline notes](docs/develop-guides/releases/0.8.0.md).

Container shares the host kernel and suits local evaluation and trusted single-tenant workloads. For VM isolation or persistent user environments, select Cube in the [quick start](docs/intro/quick-start.md) and prepare a Linux/KVM execution node.

### 1. Get the Code and Initialize

```bash
git clone https://github.com/KrisWuli006/k-graph-saas.git
cd k-graph-saas
./scripts/init.sh
```

On Windows, run `.\scripts\init.ps1` in PowerShell. The script prompts for a SiliconFlow API Key, generates independent application secrets, a runner authentication token, and an instance identifier, then prepares base images. Configure other model providers after signing in. Keep existing secrets when reusing `.env`; to switch to Container, set `SANDBOX_BACKEND=container` and rerun initialization.

### 2. Start Services

```bash
docker compose --profile container config --quiet
docker compose --profile container up --build -d
```

The `container` profile builds the sandbox image and starts its runner. Sandbox networking is disabled by default; see [Container sandbox](docs/advanced/container-sandbox.md) for configuration and limitations.

### 3. Verify the Deployment

```bash
docker compose --profile container ps
curl --fail http://localhost:5050/api/system/ready
```

Once `status` is `ready`, open [http://localhost:5173](http://localhost:5173), initialize the superadmin account, and sign in. Ask an agent to create `hello.txt`, then verify its contents in the workspace; see the [quick start](docs/intro/quick-start.md) for the full check. API documentation is available at [http://localhost:5050/docs](http://localhost:5050/docs).

## Documentation

- [Project overview](docs/intro/project-overview.md): Capabilities, concepts, and system boundaries.
- [Quick start](docs/intro/quick-start.md): Choose a sandbox and start a development environment.
- [Command-line client](docs/intro/cli.md): Sign in, chat, send attachments, and query knowledge bases.
- [Public Agent API quick start](docs/intro/agents-api-quickstart.md): Create sessions, submit messages, and read results from external applications.
- [Model configuration](docs/intro/model-config.md): Connect chat, embedding, and rerank models.
- [Knowledge base tutorial](docs/intro/knowledge-base.md): Create knowledge bases and verify retrieval.
- [Agent development](docs/agents/agents-config.md): Configure agents, tools, and extensions.
- [Production deployment](docs/advanced/deployment.md): Deployment, upgrades, backups, and troubleshooting.
- [Changelog](docs/develop-guides/changelog.md): Published changes.

## Feature Showcase

These screenshots use the **kris** demo account and sample data to show a workflow from document ingestion to report delivery.

k-graph-saas connects knowledge ingestion, agent execution, and team governance into one workflow. The following six modules introduce its core capabilities:

| Module | What It Solves | Key Capabilities |
| --- | --- | --- |
| Unified agent workspace | Ask questions, execute tasks, and receive deliverables in one interface | Multi-turn conversations, knowledge retrieval, task status, human approval |
| Knowledge bases and RAG | Provide retrieved context for answers | Multi-format ingestion, Embedding/Rerank, retrieval testing, RAG evaluation |
| Knowledge graphs and relationships | Explore entity relationships across documents | Graph construction, file filters, path analysis, source navigation and export |
| Multi-agent execution and extensions | Delegate complex tasks to specialized roles and tools | SubAgents, Skills, MCP, Tools, agent configuration |
| Sandbox workspace and artifacts | Turn conversations into reusable files | Isolated file systems, file generation, online preview, downloads |
| Team governance and operations | Manage capabilities, permissions, and execution in multi-user environments | Multi-tenancy, user and department permissions, model configuration, API Keys, Dashboard |

### 01 · Unified Agent Workspace

Reference knowledge base documents, personal files, or extension Skills in the same chat interface. View task execution status and receive answers or generated files directly in the conversation.

- Use `@` to quickly reference knowledge bases, files, and specific Skills.
- View task breakdowns, tool execution status, and context token usage.
- Preview and download generated artifacts.

![k-graph-saas · Agent workspace](docs/public/showcase/workbench.png)

<details>
<summary><strong>More screenshots: conversations, execution status, and human approval</strong></summary>

**Long-running task status and execution tracking**

While complex tasks run asynchronously in the background, the interface shows the agent's reasoning progress, plans, subtask status, and tool logs in real time, making long-running work visible rather than leaving users waiting without feedback.

![k-graph-saas · Execution status and model usage](docs/public/showcase/execution.png)

**Human approval and delivery cards**

The default approval mode requires confirmation for command execution and file writes outside the current Project; writes inside the Project proceed without approval. Fully trusted mode disables these approvals. Delivery cards let users preview or save files when a task finishes.

![k-graph-saas · File write approval](docs/public/showcase/approval.png)

</details>

### 02 · Knowledge Bases and RAG

Manage team materials centrally and parse them into structured knowledge bases. Agents can retrieve relevant document chunks as context for answering questions.

- Manage files and directories centrally, with live parsing progress, chunk details, and token statistics.
- Configure Embedding and Rerank algorithms, and test and tune multiple retrieval paths directly in the management interface.
- Use built-in RAG evaluation tools and real Q&A datasets to measure retrieval and answer quality.

![k-graph-saas · Knowledge base files and creators](docs/public/showcase/knowledge.png)

<details>
<summary><strong>More screenshots: ingestion, retrieval, and evaluation</strong></summary>

**Document parsing and chunk management**

Support common formats including PDF, Word, PowerPoint, Excel, and Markdown. MinerU and PaddleOCR cloud services, optional self-hosted MinerU, and lightweight RapidOCR extract text, images, and tables for chunking and vector retrieval.

![k-graph-saas · Document chunks and source text](docs/public/showcase/chunks.png)

**Knowledge base types and external sources**

Alongside the built-in local vector knowledge base, k-graph-saas connects to external knowledge services such as Dify and Notion. A unified retriever makes them available to agents.

![k-graph-saas · Knowledge base types](docs/public/showcase/sources.png)

**Retrieval testing and reranking**

An interactive retrieval testing workspace lets you enter a query and inspect initial embedding similarity scores, hybrid retrieval results, and score changes after reranking, making recall quality easier to verify.

![k-graph-saas · Retrieval and reranking](docs/public/showcase/retrieval.png)

**RAG evaluation**

Build benchmark Q&A datasets and run batch retrieval recall evaluations. With reference answers and a judge model, evaluate answer correctness to identify knowledge gaps and configuration weaknesses.

![k-graph-saas · Evaluation datasets and runs](docs/public/showcase/evaluation.png)

Automatically generate single-hop and multi-hop Q&A pairs.

![k-graph-saas · Vector-based question generation](docs/public/showcase/qa-generation.png)

![k-graph-saas · Graph-assisted question generation](docs/public/showcase/qa-graph.png)

![k-graph-saas · Per-question evaluation](docs/public/showcase/results.png)

</details>

### 03 · Knowledge Graphs and Relationships

In **Knowledge base → Knowledge graph → Path analysis**, click two entities or search by name. In this sample, three steps connect a dairy farm to a store through purchase, loading, and delivery records.

- Find the shortest path in the loaded subgraph. Play the steps or select one to highlight its relationship. Filter by file or traverse in reverse without changing the original arrows.
- Select a node or relationship to inspect its sources. Open a source to locate the original passage and line numbers.
- Export a Markdown snapshot of indexed excerpts without a model. These may differ from the original formatting. Only **Explain path** sends relationships and up to 1,200 characters from each indexed chunk to the default model. Both export and explanation support 1–8 steps.

![k-graph-saas · Path analysis and source evidence](docs/public/showcase/graph-path.png)

<details>
<summary><strong>More screenshots: graph construction and entity relationships</strong></summary>

**Node details and multiple sources**

![k-graph-saas · Inspecting a node across documents](docs/public/showcase/graph.png)

**Step-by-step explanation and source location**

These examples use synthetic documents and a local model replay. Compare the explanation with the highlighted passage in the source document.

![k-graph-saas · Explanation alongside the excerpt](docs/public/showcase/graph-narration.png)

![k-graph-saas · Highlighted passage in the original document](docs/public/showcase/graph-source.png)

**Graph construction and index status**

After an administrator submits a build job for indexed Milvus document chunks, the system extracts entities and relationships and writes them to Neo4j. Document parsing does not automatically start graph construction. View entity and relationship counts and background job progress.

![k-graph-saas · Graph indexing status](docs/public/showcase/graph-build.png)

**Entity relationships**

This example connects suppliers, incoming inspections, production batches, and sales records in a food traceability graph.

![k-graph-saas · Entity relationships](docs/public/showcase/graph-overview.png)

</details>

### Research and live intelligence

Use **Knowledge bases → Web research** to turn a question into a new topic library, or open **Research** in an existing Milvus library. Schedule checks for selected pages, inspect change notifications, replay the timeline, and compare versions. Select sources and shared notes for three independent research roles and an editor. Download the resulting report with citations as Markdown or printable HTML.

**Knowledge graph → 3D** supports rotation, zoom and entity selection. The **Intelligence dashboard** shows recent changes and lets you save, replay and compare graph snapshots. Graph extraction is started separately. See the [research guide](docs/advanced/knowledge-base-graph.md#全网研究与情报大屏).

![k-graph-saas · Live intelligence dashboard](docs/public/showcase/research-screen.png)

<details>
<summary><strong>Topic creation, history, reports and 3D exploration</strong></summary>

This fictional cold-chain example uses local search, embedding and chat replays. Configure providers before using these features.

![k-graph-saas · Create a topic from a question](docs/public/showcase/research-create.png)

![k-graph-saas · Collected sources and indexing status](docs/public/showcase/research-imported.png)

![k-graph-saas · Source timeline and version comparison](docs/public/showcase/research-timeline.png)

![k-graph-saas · Shared memory and research roles](docs/public/showcase/research-team.png)

![k-graph-saas · A report with versioned citations](docs/public/showcase/research-report.png)

![k-graph-saas · 3D view of the current subgraph](docs/public/showcase/research-space.png)

</details>

### 04 · Multi-Agent Execution and Extensions

Combine models, prompts, knowledge bases, external tools, and specialized sub-agents in a single agent. For complex tasks, the main agent plans and delegates work while multiple SubAgents execute asynchronously in parallel. Skills and MCP provide additional capabilities.

- Configure the agent's base model, connected knowledge bases, tool access, and system prompt.
- Run multiple SubAgents asynchronously in parallel for deep research, data analysis, or content generation.
- Use native support for Skills extensions and MCP (Model Context Protocol).

![k-graph-saas · Agent management](docs/public/showcase/agents.png)

<details>
<summary><strong>More screenshots: agent configuration, sub-agents, and extensions</strong></summary>

**Agent configuration and behavior customization**

Modular configuration lets you combine models, knowledge bases, custom Tools, MCP services, initial prompts, and sub-agents. Configure sharing visibility within departments or teams as needed.

![k-graph-saas · Agent configuration](docs/public/showcase/agent-config.png)

**Parallel sub-agent execution**

The main agent can break a complex, multi-step task into independent assignments and dispatch specialized SubAgents in parallel—for example, researching regulations in different domains or writing separate report chapters. Their results are collected and summarized when they finish.

![k-graph-saas · Agent collaboration](docs/public/showcase/delegation.png)

**Skills, MCP, and ecosystem extensions**

Connect and manage Skills and external MCP servers in one place, with role-specific permissions and access scopes. Progressive disclosure dynamically resolves and loads tools when they are needed. Online Skill installation supports skills.sh and the ModelScope community.

![k-graph-saas · Skills](docs/public/showcase/skills.png)

View and edit Skills online.

![k-graph-saas · Skill editor](docs/public/showcase/skill-editor.png)

Configure Skill permissions and dependencies.

![k-graph-saas · Skill permissions and dependencies](docs/public/showcase/skill-access.png)

Built-in tool list.

![k-graph-saas · Built-in tools](docs/public/showcase/tools.png)

</details>

### 05 · Sandbox Workspace and File Artifacts

Agents can read and write files through sandbox tools. Beyond answering questions in chat, agents can turn research and analysis into Markdown documents, spreadsheets, HTML pages, or executable code that users can view and download from the workspace.

- Limit the files tools can access through the sandbox.
- Generate illustrated reports, data analysis charts, web pages, and other artifacts.
- Preview supported file formats in the browser and download files as an archive.

![k-graph-saas · Workspace with an HTML report](docs/public/showcase/workspace.png)

<details>
<summary><strong>More screenshots: file management, online preview, and task delivery</strong></summary>

**Workspace file management**

Visually manage files read and produced in the workspace during task execution. Directory hierarchies, file types, and sizes are displayed clearly, making intermediate artifacts easier to reuse across conversations.

![k-graph-saas · Workspace files](docs/public/showcase/files.png)

**Online preview for HTML, PDF, charts, and code**

Render and interact with generated reports, HTML visualizations, images, charts, and scripts in the browser's built-in previewer without downloading them first. Markdown files can also be edited and saved online.

![k-graph-saas · Markdown preview](docs/public/showcase/preview.png)

**File delivery in conversations**

When a task finishes, structured delivery cards appear in the conversation with file summaries, formats, and action buttons. Open a preview or save files locally.

![k-graph-saas · File delivery cards](docs/public/showcase/delivery.png)

</details>

### 06 · Team Governance and Operations

Built for collaboration across teams and enterprises. Administrators centrally manage members and departments, configure model credentials and API Keys, and monitor platform operations and usage metrics through dashboards.

- Configure access and management permissions for resources such as knowledge bases and agents by user, department, and sharing scope.
- Centrally configure models from multiple providers and manage API Key credentials.
- Track usage, request trends, and resource load to support stable operations.

![k-graph-saas · Knowledge base permissions](docs/public/showcase/permissions.png)

<details>
<summary><strong>More screenshots: permissions, models, and operational data</strong></summary>

**Users, departments, and fine-grained permissions**

User, department, and resource sharing scopes control access to and management of knowledge bases and agents. Sandbox workspaces are isolated by user.

![k-graph-saas · Users and departments](docs/public/showcase/members.png)

**Model providers and centralized credentials**

Connect providers including OpenAI, Anthropic, DeepSeek, Qwen, and OpenAI-compatible self-hosted endpoints such as vLLM. Maintain API Key credentials centrally and assign model capabilities while keeping secrets hidden from ordinary members.

![k-graph-saas · Model providers](docs/public/showcase/providers.png)

**Dashboard and system monitoring**

Operational dashboards show session, model and tool calls, token usage, and VM statistics to support capacity planning and cost tracking.

![k-graph-saas · System overview](docs/public/showcase/dashboard.png)

![k-graph-saas · Usage and resource metrics](docs/public/showcase/usage.png)

</details>

## Contributing

Issues, documentation improvements, bug fixes, and new features are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md) for the development workflow and the [contribution guide](docs/develop-guides/contributing.md) for the full guidelines.

Thanks to all contributors for supporting this project!

<a href="https://github.com/KrisWuli006/k-graph-saas/graphs/contributors">
  <img src="https://contrib.rocks/image?repo=KrisWuli006/k-graph-saas&max=100&columns=10" />
</a>

## Upstream Baseline and Additions

- **Upstream provenance and license**: The initial commit `31075bd` of `k-graph-saas` is derived from [xerrors/Yuxi](https://github.com/xerrors/Yuxi) at commit `2e8b436` (2026-11-06, MIT License). Both trees contain 2,292 files, with 2,260 identical files and the original [LICENSE](LICENSE) (`Copyright (c) 2025 Yuxi Project Contributors`) preserved verbatim. History was not imported via a GitHub fork and existing commits are not rewritten; the exact baseline commit is documented here for independent verification.
- **Additions over upstream**:
  - **Knowledge graph evidence and path analysis** (`5dc15d6`, `2cff509`): visible-subgraph shortest path analysis, step-by-step highlighting, source document navigation, evidence-only Markdown export, optional AI narration, and UI navigation updates.
  - **Research workbench** (current branch, knowledge schema v3): topic-scoped knowledge base creation, public web source deduplication and scheduled change monitoring, revision timeline and line-by-line diffs, removable failed sources without history, shared research notes, multi-role cited reports (Markdown/HTML export), and 3D entity-graph snapshots with frame comparison.
  - **Unified package and CLI entrypoints** (`b00e464`, `3f433c4`): backend package renamed to `k_graph_saas`, CLI and documentation entrypoints aligned to `k-graph-saas`.
- **Intentional compatibility retentions**: Environment variables (`YUXI_*`), Public API field prefixes (`yuxi.*`), and existing Cube/Sandbox template names remain unchanged to preserve deployment and protocol compatibility. If you prefer to track upstream releases directly, use [xerrors/Yuxi](https://github.com/xerrors/Yuxi).
- **Verification boundary**: Changes are verified with engineering contract checks, backend unit and real PostgreSQL/HTTP integration tests, frontend unit/lint/build checks, and documentation builds. External web search, fetch, and LLM calls in automated tests use controlled fixtures and do not substitute for live provider validation.

---

k-graph-saas is built on and draws on the following open-source projects:

- [Yuxi](https://github.com/xerrors/Yuxi): Upstream codebase baseline (commit `2e8b436`, MIT License).
- [LightRAG](https://github.com/HKUDS/LightRAG): Early graph construction and retrieval ideas.
- [DeepAgents](https://github.com/langchain-ai/deepagents): Deep agent framework.
- [DeerFlow](https://github.com/bytedance/deer-flow): Sandbox agent architecture ideas.
- [RAGFlow](https://github.com/infiniflow/ragflow): Document chunking strategies.
- [LangGraph](https://github.com/langchain-ai/langgraph): Agent orchestration foundation.
- [QwenPaw](https://github.com/agentscope-ai/QwenPaw): Model configuration and personal file area design.

## License

k-graph-saas itself is licensed under the MIT License. See [LICENSE](LICENSE) for details. Third-party components included through Docker Compose retain their own licenses. Before redistribution or commercial deployment, check the upstream licenses and source-code obligations for the actual image versions you use; see the [production deployment guide](docs/advanced/deployment.md) for the relevant boundaries.
