# 架构说明

问项（AskProject）是**本地优先（local-first）的纯静态 PWA**：没有自建后端，所有数据保存在浏览器本地（IndexedDB）；跨设备同步通过可插拔的同步适配器写入用户自己的 WebDAV；AI 能力由用户自填的 OpenAI 兼容接口提供。

## 总体分层

```
apps/web                     Web 应用：React 19 + Vite，页面、组件、状态（zustand）、本地解析
  └─ packages/ui             设计系统（tokens、基础组件、图标），不依赖业务
  └─ packages/core           与界面无关的核心层：领域模型、查询、草稿、工作区、加密、同步、AI
workers/webdav-cors-proxy    Cloudflare Worker：无状态 WebDAV CORS 中转（可选）
docs/                        架构、部署、同步、AI 文档
```

设计约束：

- **核心层无运行时依赖**，只使用标准 Web API（`crypto.subtle`、`fetch`、`TextEncoder` 等），可在浏览器、Worker、Tauri WebView、Capacitor WebView 中运行。
- **UI 与业务解耦**：React 组件只通过 `@askproject/core` 的 `Workspace` 与 `SyncEngine` 等对象读写数据；未来扩展桌面端/移动端时直接复用 `packages/core` 与 `packages/ui`。
- **扩展能力**：Monorepo 预留 `apps/desktop`（Tauri 2，macOS / Windows）与 `apps/mobile`（Capacitor，Android / iOS / HarmonyOS）的位置，首版不建空壳；原生套壳的另一个收益是可直接发请求，绕过 WebDAV CORS 限制。

## 核心数据模型（`packages/core/src/types.ts`）

| 实体 | 说明 |
| --- | --- |
| `Person` | 人员档案：姓名、联系方式（电话、邮箱）、部门、岗位、角色、技能标签、任职状态、关联项目（`{ projectId, role }`）、备注、自定义字段、创建/更新时间 |
| `Project` | 轻量项目实体：名称、描述、状态（规划中/进行中/暂停/已完成）、成员 ID 列表、时间 |
| `CustomFieldDef` | 自定义字段定义：名称、类型（文本、数字、日期、单选、多选）、选项、是否必填 |
| `Attachment` | 上传的资料：文件名、扩展名、大小、解析文本、解析状态、上传时间；原文件存 IndexedDB `blobs` |
| `Draft` / `DraftItem` | AI 生成的录入草稿：新增或更新、字段值、匹配到的人员 ID、警告码 |
| `HistorySnapshot` | 每次写入前的本地快照（最多保留 30 份），用于回滚 |
| `AppData` | 上述实体的聚合根，带 `schemaVersion` |

数据模型从第一天起保留 `memberIds`、负责人等字段，但首版定位为**单用户多设备**，不做多人协作与权限。

## 本地存储（`apps/web/src/lib/db.ts`）

IndexedDB 数据库 `askproject`（版本 1）：

| 对象仓库 | 键 | 内容 |
| --- | --- | --- |
| `kv` | `key` | `data`（当前 `AppData`）、`meta`（修订号等） |
| `snapshots` | `id` | 写入前历史快照 |
| `blobs` | `id` | 已上传资料的原文件二进制 |

浏览器设置（AI 配置、WebDAV 配置、主题、设备 ID、加密校验值等）存于 `localStorage` 的 `askproject.settings.v1`；对话记录存于 `askproject.conversations.v1`。

### 写路径：`Workspace`

`apps/web/src/lib/store.ts` 中的全部写操作都调用 `Workspace.mutate(label, recipe)`：

1. 基于当前数据计算新数据；
2. 先写入一条历史快照（含标签与新数据），再持久化新数据；
3. 修订号 `revision + 1`，通知订阅者刷新界面。

AI 写入走同一条路径：`applyDraft` 先生成快照，再应用草稿。因此任何 AI 写入都可以从「系统设置 → 数据与历史」回滚。

## AI 子系统（`packages/core/src/ai/`）

- **客户端** `client.ts`：统一 OpenAI 兼容协议 `POST {baseUrl}/chat/completions`，支持普通与流式（SSE）响应，累积 `tool_calls` 增量。
- **对话代理** `agent.ts`：`runAgent` 执行工具调用循环（最多 6 步）：模型请求工具 → 本地执行 → 结果回填 → 继续生成。
- **只读工具** `tools.ts`：`overview_stats`、`list_people`、`get_person`、`list_projects`、`list_custom_fields`。模型按需查询本地数据，用于统计与汇总，不把全量数据塞进上下文。
- **资料抽取** `extract.ts`：`extractFromText` / `extractFromImage` 把解析后的文本或图片交给模型，输出结构化 `ExtractionResult`（新人员候选、对已有人员的更新、需要新建的项目）；`sanitizeExtraction` 做字段清洗与项目名解析。
- **草稿** `drafts.ts`：`buildDraftFromExtraction` 生成 `Draft`，`diffPersonInputs` 计算字段级差异，`applyDraft` 写入。存在未匹配上的更新时附加警告码 `no_match_for_update`。
- **文件解析** `apps/web/src/lib/parse.ts`：PDF（pdfjs-dist）、DOCX（mammoth）、XLSX/CSV（SheetJS）、MD/TXT 在本地抽取文本；图片直接交给视觉模型。默认单文件上限 20MB。
- **人员导入导出** `transfer.ts`：CSV 解析与序列化、自动识别常见中英文表头并匹配自定义字段、逐行校验与预览、按姓名匹配去重或更新、项目名解析与自动创建；批量操作、导入与历史快照清理由 `Workspace` 提供一次性提交。

## 同步与加密（`packages/core/src/sync/`、`storage/crypto.ts`）

- **可插拔适配器** `SyncAdapter`：`WebDavAdapter` 为内置实现（GET/PUT/DELETE/MKCOL/HEAD/PROPFIND）；配置了中转地址时请求发往中转，目标地址放在 `X-Target-Url` 头。
- **远端布局**：
  - `askproject/data.askproj`：同步信封（JSON），包含 `format: "askproject.sync"`、`version`、`revision`、`deviceId`、`updatedAt`、`encrypted`、可选 `salt`、`payload`（Base64）。
  - `askproject/attachments/{attachmentId}`：附件原文件。
- **端到端加密**：默认开启。口令经 PBKDF2-SHA256（250,000 次迭代、随机盐）派生 256 位密钥，载荷用 AES-GCM 加密；密文前缀 `ASK1`（魔数 + 12 字节 IV + 密文与认证标签）。云端只保存密文；口令与派生密钥只在本机内存中，**口令丢失后云端数据不可恢复**。
- **同步引擎** `SyncEngine`：比较 `本地修订号 / 上次同步的远端修订号 / 远端修订号`：
  - 本地未改、远端有更新 → 拉取（pulled）；
  - 本地有改、远端未变 → 推送（pushed），先上传附件再写信封；
  - 双方都改 → 冲突（conflict），由用户选择保留本地或采用云端，并在弹窗中查看差异（`diffAppData`）。
- 详细的 WebDAV 配置、CORS 说明与冲突处理见 [webdav-setup.md](webdav-setup.md)。

## 前端结构（`apps/web/src/`）

- `App.tsx`：壳层布局（侧边栏 + 顶栏 + 页面 + 右侧 AI 抽屉 + 各弹窗）。
- `lib/store.ts`：基于 zustand 的全局状态与全部业务动作；模块级持有单例 `Workspace`。
- `components/AIDrawer.tsx`：右侧推拉式抽屉，可拖动左缘调宽（写入 `--ai-drawer-width` 并持久化），可折叠为右下角悬浮按钮；支持历史对话、流式回复、工具调用标签、附件上传（文件走抽取草稿流程）。
- `components/DraftModal.tsx`：草稿确认弹窗，逐条勾选、展示新增 / 更新与字段级差异。
- `pages/PeoplePage.tsx`：人员管理工具栏（搜索、状态/部门/项目筛选、导入导出与批量操作）与**固定行高虚拟滚动**列表，面向万级数据。
- `pages/MaterialsPage.tsx`、`pages/ProjectsPage.tsx`、`pages/settings/*`：资料管理（检索、筛选、下载与预览）、项目管理（筛选、排序与详情）与系统设置各分区。
- `i18n/zh-CN.ts` + `i18n/index.ts`：所有界面文案走语言包，首版仅简体中文，新增语言只需增加语言包文件。

## 性能设计

- 首屏只加载应用外壳；PDF / DOCX / XLSX 解析库通过动态 `import()` 按需加载。
- 人员列表自实现虚拟滚动（`ROW_HEIGHT = 58`），只渲染可视区域行；筛选函数 `filterPeople` 为纯函数，10,000 条数据在 200ms 内完成（有自动化测试断言）。
- 派生数据（筛选结果、统计）按数据快照与筛选条件做记忆化。

## 发布形态

- Web / PWA：Vite 构建为纯静态站点，`base: './'` 相对路径，可部署到任意子路径（GitHub Pages、Cloudflare Pages、对象存储）。
- 离线外壳：`apps/web/public/sw.js` 缓存应用外壳；导航请求网络优先并回退到缓存的 `index.html`。
- 跨平台套壳（预留）：`packages/core` 不依赖 DOM 布局，可直接嵌入 Tauri（macOS / Windows）或 Capacitor（Android / iOS / HarmonyOS）容器。