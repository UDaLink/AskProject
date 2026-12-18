# 部署指南

问项（AskProject）的构建产物是**纯静态文件**（`apps/web/dist`），不需要任何服务器运行时。把网页放进浏览器书签，打开即用；也可以安装为 PWA。

## 默认方案：GitHub Pages（自动部署）

仓库内置了 `.github/workflows/deploy.yml`：

1. 把仓库推送到 GitHub（推送前请先确认，见根目录 [CONTRIBUTING.md](../CONTRIBUTING.md)）。
2. 打开仓库 **Settings → Pages → Build and deployment → Source**，选择 **GitHub Actions**。
3. 推送到 `main` 分支后，工作流会自动构建并把 `apps/web/dist` 发布到 Pages。
4. 访问 `https://<用户名>.github.io/<仓库名>/` 即可；如果是 `<用户名>.github.io` 仓库，则直接是 `https://<用户名>.github.io/`。

说明：

- `apps/web/vite.config.ts` 使用 `base: './'` 相对路径，站点部署在任意子路径都能正常工作。
- 如果之后绑定自定义域名，在 Pages 设置里配置即可，无需改构建配置。
- 页面刷新与 `sw.js` 的 Service Worker 作用域为站点根路径，首次访问后离线外壳即可用。

## 备选方案：Cloudflare Pages

1. 登录 Cloudflare 控制台 → **Workers & Pages → Create → Pages → Connect to Git**。
2. 构建命令：`pnpm build`；输出目录：`apps/web/dist`。
3. 根目录选择仓库根，Node 版本设为 22（可用环境变量 `PNPM_VERSION=10` 或依赖 `packageManager` 字段）。
4. 部署完成后访问 `<项目>.pages.dev`。

Cloudflare Pages 免费额度足够个人使用，国内访问速度通常也较稳定。也可以把 `apps/web/dist` 手动上传到任何静态托管（Netlify、Vercel、对象存储 + CDN 等）。

## 本地构建与自测

```bash
pnpm install
pnpm build        # 产物在 apps/web/dist
pnpm preview      # 本地预览生产构建
```

> 用 `pnpm preview` 或任何静态服务器（如 `npx serve apps/web/dist`）都可以在本地验证 PWA 与 Service Worker；直接双击 `index.html` 以 `file://` 打开时浏览器会限制 Service Worker，不推荐。

## 关于 WebDAV 跨域中转

跨设备同步若使用 WebDAV，需要中转时单独部署 `workers/webdav-cors-proxy`（Cloudflare Worker，免费额度），步骤见 [webdav-setup.md](webdav-setup.md) 与 [workers/webdav-cors-proxy/README.md](../workers/webdav-cors-proxy/README.md)。

## 更新与缓存

- 发布新版本后，前端资源文件名带内容哈希，Service Worker 在用户下次访问时会重新拉取并更新缓存。
- 应用数据在本地 IndexedDB 中，升级站点不会丢失数据；建议升级前在「系统设置 → 数据与历史」导出一份备份。

## 发布前检查清单

- [ ] `pnpm lint`、`pnpm typecheck`、`pnpm test:coverage`、`pnpm build` 全部通过
- [ ] 更新 `CHANGELOG.md` 与版本号（SemVer）
- [ ] 中转 Worker 已收紧 `ALLOWED_ORIGIN` 与 `ALLOWED_HOSTS`
- [ ] 已设置端到端加密口令并妥善记住