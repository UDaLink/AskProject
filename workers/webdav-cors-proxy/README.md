# 问项 AskProject · WebDAV CORS 中转（Cloudflare Worker）

多数 WebDAV 服务默认不返回 CORS 响应头，浏览器直接访问会被拦截。这个 Worker 是一个**无状态中转**：它不保存任何数据，只把请求转发到你指定的 WebDAV 地址并补上 CORS 头。免费额度对个人使用足够，**不需要买服务器**。

## 部署（约 3 分钟）

1. 注册并登录 [Cloudflare 控制台](https://dash.cloudflare.com/)（免费计划即可）。
2. 在本目录执行：

   ```bash
   npx wrangler login
   npx wrangler deploy
   ```

   部署成功后终端会输出中转地址，形如 `https://askproject-webdav-relay.<你的子域>.workers.dev`。

3. 打开问项的「设置 → 同步 → WebDAV 中转地址」，填入上一步得到的地址并保存。

> 不想用命令行：也可以在 Cloudflare 控制台创建 Worker，把 `src/index.js` 的内容粘贴进去并部署，再在「变量」里配置下面的环境变量。

## 环境变量

在 `wrangler.toml` 的 `[vars]` 或 Cloudflare 控制台设置：

| 变量 | 说明 | 示例 |
| --- | --- | --- |
| `ALLOWED_ORIGIN` | 允许调用本中转的前端来源，多个用逗号分隔；`*` 表示不限 | `https://your-name.github.io` |
| `ALLOWED_HOSTS` | 允许中转的目标 WebDAV 主机，多个用逗号分隔；留空不限制 | `dav.jianguoyun.com` |

**强烈建议**上线后把 `ALLOWED_ORIGIN` 改成你自己的站点地址，并在 `ALLOWED_HOSTS` 里只保留你的 WebDAV 主机，避免被他人当作开放代理使用。

## 工作原理

- 前端把目标地址放在 `X-Target-Url` 请求头中，中转据此转发；其余请求头（含 `Authorization`、`Depth`、`Overwrite` 等）原样透传。
- 响应状态码、正文与 `ETag`、`DAV` 等响应头原样回传，并附加 `Access-Control-Allow-*` 响应头。
- 浏览器预检请求（`OPTIONS`）由中转直接返回 `204`。
- 不解析、不记录、不存储任何请求内容；同步数据仍由端到端加密保护。

## 本地调试

```bash
npx wrangler dev
```

默认监听 `http://localhost:8787`。