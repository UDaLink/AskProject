# 问项 · AskProject

**AskProject（问项）** 是一个本地优先、AI 驱动的项目管理工作台，首要模块是**人员管理**。它是一份纯静态 Web 应用（PWA）：无需自购服务器，打开书签即可使用；数据保存在浏览器本地，可端到端加密后通过 WebDAV 在你自己的网盘里跨设备同步；右侧推拉式 AI 抽屉支持对话查询汇总、上传资料并由 AI 整合成人员档案（确认后入库）。

> AskProject (问项) is a local-first, AI-assisted project management workbench with people management at its core. It is a static PWA: no server to run, bookmark and use, local-first data with optional end-to-end encrypted WebDAV sync, and a push-out AI drawer for chatting with your data and turning uploaded documents into structured people records (with draft confirmation).

## 特性

- **人员管理**：内置字段（姓名、联系方式、部门、岗位、角色、技能标签、任职状态、关联项目/角色、备注）+ 自定义字段（文本、数字、日期、单选、多选），支持搜索、筛选与虚拟滚动大列表；支持多选批量改状态/改部门/删除，CSV / Excel（.xlsx）预览校验后导入与 CSV 导出
- **项目管理**：项目实体（名称、描述、状态、成员）与人员双向关联，支持搜索、状态筛选、排序与项目详情弹窗
- **AI 抽屉**：右侧推拉式面板，可拖拽调宽、可折叠；工具调用查询本地数据完成筛选、统计、汇总；流式回复
- **资料管理**：支持 PDF / Word / Excel / Markdown / TXT / 图片；支持文件名搜索、解析状态与类型筛选、排序、下载原文件与应用内预览（图片、文本/Markdown/CSV、PDF）；本地解析文档后交给 AI 生成结构化草稿，字段级差异确认后写入，可撤销回滚
- **跨设备同步**：WebDAV 直连 + 可选的 Cloudflare Worker 跨域中转（一键部署、免费额度）；快照文件 + 修订号 + 冲突提示；支持「修改后自动同步」（防抖 5 秒、最小间隔 60 秒、失败退避重试）；默认端到端加密（AES-GCM）
- **开源与跨平台**：Apache-2.0；pnpm Monorepo，`packages/core` 与 UI 解耦，预留 Tauri（macOS/Windows）与 Capacitor（Android/iOS/HarmonyOS）套壳扩展能力
- **PWA**：可安装到桌面/主屏，Service Worker 离线外壳缓存
- **深浅主题、⌘K 命令面板、国际化架构（首版简体中文）**

## 快速开始

```bash
pnpm install
pnpm dev          # 启动本地开发
pnpm build        # 构建到 apps/web/dist
pnpm test         # 运行单元测试
pnpm test:coverage
```

部署：构建产物是纯静态文件，默认通过 GitHub Pages 工作流自动部署；也可直接部署到 Cloudflare Pages 等任意静态托管。详见 [docs/deployment.md](docs/deployment.md)。

## 配置

- **AI 服务**：在「系统设置」中填写任意 OpenAI 兼容接口的 Base URL、API Key 与模型名（内置豆包、DeepSeek、Kimi、通义千问、OpenAI、Ollama 等预设）。Key 仅保存在本机浏览器。
- **WebDAV 同步**：在「系统设置」中填写 WebDAV 地址、账号与应用密码。若服务未开启 CORS，可部署 [workers/webdav-cors-proxy](workers/webdav-cors-proxy/README.md) 提供的中转 Worker，见 [docs/webdav-setup.md](docs/webdav-setup.md)。
- **端到端加密**：默认开启；口令仅保存在你的记忆中，忘记后云端数据无法恢复（本机数据不受影响）。

## 仓库结构

```
apps/web                   Web 应用（React 19 + TypeScript + Vite）
packages/core              领域模型、查询、加密、草稿、导入导出、工作区、同步、AI（与界面无关）
packages/ui                设计系统、图标与基础组件
workers/webdav-cors-proxy  Cloudflare Worker：WebDAV 跨域中转
docs/                      架构、部署、同步、AI 与开发文档
.github/                   CI、Pages 部署、Issue/PR 模板、Dependabot
```

## 文档

- [架构说明](docs/architecture.md)
- [部署指南](docs/deployment.md)
- [WebDAV 同步与加密](docs/webdav-setup.md)
- [AI 服务配置](docs/ai-providers.md)
- [开发与贡献指南](CONTRIBUTING.md)

## 许可证

[Apache License 2.0](LICENSE) © AskProject Contributors