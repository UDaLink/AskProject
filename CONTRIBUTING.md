# 贡献指南

感谢你愿意为 AskProject（问项）做贡献！在提交 Issue 或 Pull Request 之前，请先阅读本指南。

## 行为准则

参与本项目即表示你同意遵守 [行为准则](CODE_OF_CONDUCT.md)。

## 开始之前

- 使用 `pnpm`（见 `packageManager` 字段）与 Node.js 20.19+（推荐 22）。
- 安装依赖：`pnpm install`
- 常用脚本：
  - `pnpm dev` 启动 Web 开发服务器
  - `pnpm lint` / `pnpm typecheck` / `pnpm test` / `pnpm test:coverage` / `pnpm build`

## 分支与提交

- `main` 为默认分支，保持可发布状态。
- 新功能或修复请从 `main` 切出特性分支，例如 `feat/people-import`、`fix/sync-conflict`。
- 提交信息遵循 [Conventional Commits](https://www.conventionalcommits.org/zh-hans/)：`feat:`、`fix:`、`docs:`、`refactor:`、`test:`、`chore:`、`ci:` 等。
- 合并请求请填写 PR 模板，说明动机、变更内容与验证方式；涉及界面的改动请附截图。

## 代码规范

- 全仓库 TypeScript 严格模式，禁止新增 `any` 断言绕过类型检查（`eslint` 允许显式 `any`，但请尽量避免）。
- 核心逻辑必须放在 `packages/core` 且保持与 DOM/UI 无关（允许使用标准 Web API，如 WebCrypto、Blob），便于未来桌面端/移动端套壳复用与单元测试。
- 界面文案统一通过 `apps/web/src/i18n` 的 `t()` 读取，不硬编码。
- **同一个功能在菜单、设置、文档、代码里只用一个名字**（术语对照见下表）。
- 不在源码目录存放临时文件、构建产物或个人配置。

## 术语对照

| 概念 | 中文名 | 代码名 |
|---|---|---|
| 人员档案模块 | 人员管理 | people / person |
| 项目模块 | 项目管理 | projects / project |
| 上传的资料与附件模块 | 资料管理 | attachments / materials |
| 配置与数据模块 | 系统设置 | settings |
| AI 整合录入的待确认结果 | 录入草稿 | draft |
| AI 侧边面板 | AI 助手 | AI drawer |
| 跨设备同步 | 同步 | sync |

## 测试

- 核心层（`packages/core`）单元测试覆盖率需 ≥ 80%；新增或修改核心逻辑必须附带测试。
- 关键路径：资料解析 → 草稿确认入库、WebDAV 同步与冲突处理、对话工具查询。
- 提交前请确保 `pnpm lint && pnpm typecheck && pnpm test:coverage && pnpm build` 全部通过。

## 发布

版本遵循语义化版本（SemVer），变更记录维护在 [CHANGELOG.md](CHANGELOG.md)。维护者负责打标签与发布。

## 安全

请勿在公开 Issue 中披露安全漏洞，见 [SECURITY.md](SECURITY.md)。