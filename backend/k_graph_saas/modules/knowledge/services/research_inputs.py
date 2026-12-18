"""专题研究的请求契约与可公开归档的 URL。"""

import hashlib
import ipaddress
import re
from typing import Annotated, Literal
from urllib.parse import parse_qsl, urlsplit, urlunsplit

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator

from k_graph_saas.modules.extensions.web.schemas import FetchInput, SearchInput

Id = Annotated[str, StringConstraints(pattern=r"^[a-z0-9]{32}$")]
Cadence = Literal[0, 1, 6, 24, 168]


class ResearchInput(BaseModel):
    """只接受明确的研究选项，拒绝调用方伪造权限、来源版本或供应商配置。"""

    model_config = ConfigDict(extra="forbid", strict=True, str_strip_whitespace=True)

    @field_validator("*", mode="before")
    @classmethod
    def reject_nul(cls, value):
        """数据库文本不支持空字节。"""
        if isinstance(value, str) and "\x00" in value:
            raise ValueError("文本中有无效字符")
        return value


class Search(ResearchInput):
    """同一研究题目可以限定时间与搜索站点。"""

    query: str = Field(min_length=1, max_length=240)
    count: int = Field(default=6, ge=1, le=12)
    time_range: Literal["OneDay", "OneWeek", "OneMonth", "OneYear"] | None = None
    sites: list[str] = Field(default_factory=list, max_length=8)

    @field_validator("sites")
    @classmethod
    def domains(cls, sites):
        """复用网页工具的域名输入契约。"""
        if any(len(site) > 253 for site in sites):
            raise ValueError("域名过长")
        return SearchInput.validate_domains(sites)


class Topic(Search):
    """新专题使用现有 Milvus 嵌入模型。"""

    name: str = Field(min_length=1, max_length=96)
    embedding_model_spec: str = Field(min_length=1, max_length=512)


class Schedule(ResearchInput):
    """0 表示只手动检查。"""

    interval_hours: Cadence

    @field_validator("interval_hours", mode="before")
    @classmethod
    def require_hours(cls, value):
        """防止布尔值被当成 1 小时间隔。"""
        if type(value) is not int:
            raise ValueError("请选择检查间隔")
        return value


class Subscription(Schedule):
    """新增来源时检查一次，用户另选频率才继续监测。"""

    fetch_kind: Literal["web", "feed"] = "web"
    url: str = Field(max_length=2048)

    @field_validator("url")
    @classmethod
    def normalize(cls, url):
        """规范化并拒绝带身份信息的网页。"""
        return public_url(url)


class Selected(ResearchInput):
    """提交时绑定用户在界面看到的材料修订号。"""

    id: Id
    version: int = Field(ge=1, le=2147483647)


class Team(ResearchInput):
    """指定报告使用的资料范围及记忆，不默认传输全部记忆。"""

    question: str = Field(min_length=1, max_length=500)
    sources: list[Selected] = Field(min_length=1, max_length=8)
    notes: list[Selected] = Field(default_factory=list, max_length=6)

    @field_validator("sources", "notes")
    @classmethod
    def unique(cls, values):
        """每条资料只出现一次，保证引用编号稳定。"""
        if len(values) != len({item.id for item in values}):
            raise ValueError("不可重复选择")
        return values


class Memory(ResearchInput):
    """管理员选择的研究记忆；修改时携带上次版本。"""

    text: str = Field(min_length=1, max_length=1200)
    version: int | None = Field(default=None, ge=1, le=2147483647)


class Snapshot(ResearchInput):
    """手工标记一次图谱状态。"""

    title: str = Field(min_length=1, max_length=100)


def public_url(value: str) -> str:
    """不保存登录链接、签名查询或本地地址。普通网页交给供应商；原始订阅另需通过域名白名单。"""
    url = urlsplit(FetchInput.validate_url(value.strip()))
    host = url.hostname.encode("idna").decode("ascii").rstrip(".").lower()
    if not host or len(value) > 2048 or "\\" in value or url.port not in (None, 80, 443):
        raise ValueError("请使用公开网页地址")
    if host.endswith((".local", ".internal", ".localhost", ".lan")):
        raise ValueError("不支持本地地址")
    try:
        address = ipaddress.ip_address(host)
    except ValueError:
        if not re.fullmatch(r"(?:[a-z0-9][a-z0-9-]*\.)+[a-z][a-z0-9-]*", host):
            raise ValueError("请输入完整的公开域名") from None
    else:
        if not address.is_global:
            raise ValueError("不支持本地地址")
        if address.version == 6:
            host = f"[{host}]"
    if any(
        re.search(r"token|signature|secret|api[-_]?key|password|credential|^key$|^sig$|^auth$", key, re.I)
        for key, _ in parse_qsl(url.query, keep_blank_values=True)
    ):
        raise ValueError("请使用不含凭据的公开网址")
    if url.port and (url.scheme, url.port) not in {("https", 443), ("http", 80)}:
        host += f":{url.port}"
    return urlunsplit((url.scheme, host, url.path or "/", url.query, ""))


def digest(value: str) -> str:
    """为规范化地址和资料正文生成稳定指纹。"""
    return hashlib.sha256(value.encode()).hexdigest()
