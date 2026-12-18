"""专题研究事实独立于搜索供应商、向量投影和可清理的作业记录。"""

from uuid import uuid4

from sqlalchemy import (
    BigInteger,
    CheckConstraint,
    Column,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
)

from k_graph_saas.infrastructure.postgres.base import JSON_VALUE
from k_graph_saas.infrastructure.postgres.base import KnowledgeBase as Base
from k_graph_saas.shared.datetime import utc_now


def new_id() -> str:
    """不使用网址或用户输入作为资源标识。"""
    return uuid4().hex


class ResearchSource(Base):
    """单库内唯一的来源、监测配置和当前发布指针。"""

    __tablename__ = "research_sources"
    __table_args__ = (
        UniqueConstraint("kb_id", "url_hash", name="uq_research_source_url"),
        UniqueConstraint("kb_id", "id", name="uq_research_source_identity"),
        CheckConstraint("fetch_kind IN ('web','feed')", name="ck_research_fetch_kind"),
        CheckConstraint("interval_hours IN (0,1,6,24,168)", name="ck_research_cadence"),
        Index("ix_research_due", "next_check_at", "id"),
    )

    id = Column(String(32), primary_key=True, default=new_id)
    kb_id = Column(String(80), ForeignKey("knowledge_bases.kb_id", ondelete="CASCADE"), nullable=False)
    url = Column(Text, nullable=False)
    url_hash = Column(String(64), nullable=False)
    fetch_kind = Column(String(8), nullable=False, server_default="web")
    title = Column(String(400), nullable=False)
    owner = Column(String(128), nullable=False)
    revision = Column(Integer, nullable=False, default=0)
    digest = Column(String(64))
    file_id = Column(String(64))
    interval_hours = Column(Integer, nullable=False, default=0)
    schedule_version = Column(Integer, nullable=False, default=1)
    next_check_at = Column(DateTime(timezone=True))
    checked_at = Column(DateTime(timezone=True))
    last_error = Column(String(160))
    created_at = Column(DateTime(timezone=True), nullable=False, default=utc_now)


class ResearchRevision(Base):
    """每次正文变化的不可变快照；保留时点和发布文件身份以供核对。"""

    __tablename__ = "research_revisions"
    __table_args__ = (
        ForeignKeyConstraint(["kb_id", "source_id"], ["research_sources.kb_id", "research_sources.id"], ondelete="CASCADE"),
        UniqueConstraint("source_id", "version", name="uq_research_revision"),
        Index("ix_research_feed", "kb_id", "id"),
    )

    id = Column(BigInteger, primary_key=True, autoincrement=True)
    kb_id = Column(String(80), nullable=False)
    source_id = Column(String(32), nullable=False)
    version = Column(Integer, nullable=False)
    title = Column(String(400), nullable=False)
    kind = Column(String(16), nullable=False)
    content = Column(Text, nullable=False)
    digest = Column(String(64), nullable=False)
    file_id = Column(String(64), nullable=False)
    markdown_key = Column(Text, nullable=False)
    run_id = Column(String(32), nullable=False, index=True)
    provider = Column(String(48), nullable=False)
    captured_at = Column(DateTime(timezone=True), nullable=False, default=utc_now)


class ResearchRun(Base):
    """研究委托和成果；作业表仍拥有实际执行状态。"""

    __tablename__ = "research_runs"
    __table_args__ = (Index("ix_research_runs_kb", "kb_id", "created_at"),)

    id = Column(String(32), primary_key=True)
    kb_id = Column(String(80), ForeignKey("knowledge_bases.kb_id", ondelete="CASCADE"), nullable=False)
    kind = Column(String(16), nullable=False)
    operator = Column(String(128), nullable=False)
    prompt = Column(String(500), nullable=False)
    options = Column(JSON_VALUE, nullable=False)
    outcome = Column(JSON_VALUE)
    created_at = Column(DateTime(timezone=True), nullable=False, default=utc_now)


class ResearchNote(Base):
    """可编辑的库内长期记忆，按现行共享权限访问。"""

    __tablename__ = "research_notes"

    id = Column(String(32), primary_key=True, default=new_id)
    kb_id = Column(String(80), ForeignKey("knowledge_bases.kb_id", ondelete="CASCADE"), nullable=False, index=True)
    text = Column(Text, nullable=False)
    author = Column(String(128), nullable=False)
    version = Column(Integer, nullable=False, default=1)
    updated_at = Column(DateTime(timezone=True), nullable=False, default=utc_now, onupdate=utc_now)


class ResearchRead(Base):
    """每个用户单独确认已看到的最新变化。"""

    __tablename__ = "research_reads"
    kb_id = Column(String(80), ForeignKey("knowledge_bases.kb_id", ondelete="CASCADE"), primary_key=True)
    uid = Column(String(128), primary_key=True)
    through = Column(BigInteger, nullable=False)


class ResearchFrame(Base):
    """图谱历史帧与当时的实体及关系，不回填成实时证据。"""

    __tablename__ = "research_frames"
    __table_args__ = (Index("ix_research_frame_kb", "kb_id", "id"),)

    id = Column(BigInteger, primary_key=True, autoincrement=True)
    kb_id = Column(String(80), ForeignKey("knowledge_bases.kb_id", ondelete="CASCADE"), nullable=False)
    title = Column(String(100), nullable=False)
    digest = Column(String(64), nullable=False)
    graph = Column(JSON_VALUE, nullable=False)
    node_count = Column(Integer, nullable=False)
    edge_count = Column(Integer, nullable=False)
    captured_at = Column(DateTime(timezone=True), nullable=False, default=utc_now)
