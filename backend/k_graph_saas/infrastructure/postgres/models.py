"""显式注册业务和知识 ORM 映射，供 Schema 初始化与测试独立装配。"""

from importlib import import_module

from k_graph_saas.infrastructure.postgres.base import BusinessBase, KnowledgeBase

MODEL_MODULES = (
    "k_graph_saas.modules.agents.models.definitions",
    "k_graph_saas.modules.agents.models.sessions",
    "k_graph_saas.modules.agents.models.cooperation",
    "k_graph_saas.modules.agents.models.inputs",
    "k_graph_saas.modules.agents.models.attachments",
    "k_graph_saas.modules.agents.models.turns",
    "k_graph_saas.modules.agents.models.runs",
    "k_graph_saas.modules.agents.models.sandbox",
    "k_graph_saas.modules.agents.models.messages",
    "k_graph_saas.modules.agents.models.feedback",
    "k_graph_saas.modules.workspace.models",
    "k_graph_saas.modules.identity.models",
    "k_graph_saas.modules.extensions.skills.models",
    "k_graph_saas.modules.extensions.mcp.models",
    "k_graph_saas.modules.models.tables",
    "k_graph_saas.modules.system.models",
    "k_graph_saas.modules.background_jobs.models",
    "k_graph_saas.modules.schedules.models",
    "k_graph_saas.modules.knowledge.models",
    "k_graph_saas.modules.knowledge.research_models",
)


def load_models() -> tuple:
    """加载全部映射并返回两个独立 metadata。"""
    for module in MODEL_MODULES:
        import_module(module)
    return BusinessBase.metadata, KnowledgeBase.metadata
