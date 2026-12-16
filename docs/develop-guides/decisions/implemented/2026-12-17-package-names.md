# k-graph-saas 发行名与导入名

状态：implemented
类型：architecture
Owner：backend/pyproject.toml

## 问题

后端目录、PyPI 元数据、CLI 目录及 npm 安装命令需要与 k-graph-saas 一致，不能把命令或导入示例指向其他项目。

## 决策

### 实现方案

后端发行包为 `k-graph-saas`，合法的 Python 导入名为 `k_graph_saas`。源码、动态装配、容器工作目录、启动入口、资源清单、CI 和文档引用共同使用同一导入根。历史决策仅修正失效的 Owner 文件指针，不改变其结论。

CLI 目录为 `packages/k-graph-saas-cli`，npm 包名为 `@kris/k-graph-saas`，可执行命令为 `k-graph-saas`。安装以本地打包为准，npm 发布是单独的维护操作。使用新配置目录，不读取或迁移其他客户端的凭据。

## 替代方案

只改 README 会留下失效的导入、安装或容器命令。额外的同名兼容包会让 Python 模块缓存、ORM 注册和应用单例出现两套身份。

## 后果

使用源码的开发者需要重新构建并更新导入；已有 CLI 用户需重新添加远程实例并登录。Public v1 的扩展字段、事件名、数据库名、卷和环境变量与产品显示名分离，避免把原有数据当作新部署。保留原许可证。

## 验证

通过 Python 锁文件、wheel 资源及实际导入检查、Linux 单测、工程契约和前端构建检查源路径。CLI 运行类型检查、单测和本地 tarball 安装，核对命令行帮助与版本。
