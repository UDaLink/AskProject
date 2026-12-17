# 更新日志

本项目遵循 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/) 格式，版本号遵循 [语义化版本](https://semver.org/lang/zh-CN/)。

## [Unreleased]

## [0.1.0] - 2026-12-17

### Added

- 首个版本：本地优先的 Web 应用（PWA）
- 人员档案管理：内置字段 + 自定义字段、搜索、筛选、虚拟滚动、详情与编辑
- 轻量项目实体：项目 CRUD 与成员关联
- 资料库：支持 PDF / Word(.docx) / Excel(.xlsx/.csv) / Markdown / TXT / 图片上传与本地解析
- AI 助手抽屉（右侧推拉、可调宽、可折叠）：OpenAI 兼容接口、流式回复、工具调用查询统计与汇总
- 资料 AI 整合录入：结构化录入草稿、字段级差异确认、写入快照回滚
- WebDAV 同步（直连 + Cloudflare Worker 跨域中转）+ 修订号冲突提示 + 本地历史快照
- 端到端加密（AES-GCM，默认开启）
- 深浅主题、⌘K 命令面板、国际化架构（简体中文语言包）
- 开源规范：Apache-2.0、贡献指南、行为准则、安全政策、Issue/PR 模板、CI 与 GitHub Pages 部署工作流