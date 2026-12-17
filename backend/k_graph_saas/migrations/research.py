"""维护窗口使用的 knowledge v2 -> v3 显式升级。默认只读，--apply 才建表。"""

import argparse
import asyncio

from sqlalchemy import inspect, text

from k_graph_saas.infrastructure.postgres.base import KnowledgeBase
from k_graph_saas.infrastructure.postgres.manager import PostgresManager
from k_graph_saas.infrastructure.postgres.models import load_models
from k_graph_saas.infrastructure.postgres.schema import get_schema_versions
from k_graph_saas.migrations.schema import schema_migration_lock
from k_graph_saas.modules.knowledge.research_models import (
    ResearchFrame,
    ResearchNote,
    ResearchRead,
    ResearchRevision,
    ResearchRun,
    ResearchSource,
)

TABLES = [model.__table__ for model in (ResearchSource, ResearchRevision, ResearchRun, ResearchNote, ResearchRead, ResearchFrame)]


async def upgrade_research(manager: PostgresManager, *, apply: bool = False) -> dict:
    """拒绝重名及不完整旧库，在同一事务内创建独立表并发布版本。"""
    load_models()
    async with schema_migration_lock(manager):
        versions = await get_schema_versions(manager)
        if versions not in ({"business": 2, "knowledge": 2}, {"business": 2, "knowledge": 3}):
            raise RuntimeError("研究模块要求已完成初始化的 business v2 和 knowledge v2/v3")
        async with manager.async_engine.begin() as conn:
            tables = await conn.run_sync(lambda db: set(inspect(db).get_table_names()))
            names = {t.name for t in TABLES}
            if not {"knowledge_bases", "knowledge_files", "knowledge_chunks", "background_jobs"} <= tables:
                raise RuntimeError("缺少基线表，请检查当前部署连接与备份")
            if versions["knowledge"] == 3:
                if not names <= tables:
                    raise RuntimeError("knowledge v3 研究表不完整")
                return {"version": 3, "created": []}
            if names & tables:
                raise RuntimeError("研究表与既有数据冲突，未修改版本")
            if not apply:
                return {"version": 2, "planned": sorted(names)}
            await conn.run_sync(lambda db: KnowledgeBase.metadata.create_all(db, tables=TABLES, checkfirst=False))
            await conn.execute(text("UPDATE yuxi_schema_migrations SET version=3, applied_at=now() WHERE domain='knowledge'"))
            return {"version": 3, "created": sorted(names)}


async def main() -> None:
    """仅使用当前部署指定的数据库，不自动更新其他域。"""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--apply", action="store_true")
    args = parser.parse_args()
    manager = PostgresManager()
    manager.initialize()
    try:
        print(await upgrade_research(manager, apply=args.apply))
    finally:
        await manager.close()


if __name__ == "__main__":
    asyncio.run(main())
