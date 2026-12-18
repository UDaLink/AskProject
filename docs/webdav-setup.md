# WebDAV 同步与端到端加密

问项把数据同步到**你自己的网盘**：不需要自购服务器，数据文件保存在你的 WebDAV 目录里，默认全程端到端加密。

## 一、准备 WebDAV 服务

支持任何标准 WebDAV 服务，例如：

- 坚果云（应用密码：账号设置 → 安全选项 → 第三方应用管理 → 添加应用密码）
- Nextcloud / ownCloud
- 自建 Alist、rclone、Apache `mod_dav`、Caddy 等

在「系统设置 → WebDAV 同步」中需要填写：

| 字段 | 说明 | 示例 |
| --- | --- | --- |
| WebDAV 地址 | 服务根地址或目标目录地址 | `https://dav.jianguoyun.com/dav/` |
| 用户名 | 服务账号（坚果云为登录邮箱） | `you@example.com` |
| 密码 / 应用密码 | 建议使用应用专用密码，不要用主密码 | `••••••••` |
| 中转地址（可选） | 下文 CORS 中转 Worker 的地址 | `https://askproject-webdav-relay.xxx.workers.dev` |

问项会在该目录下创建 `askproject/` 子目录，写入：

```
askproject/
  data.askproj                 同步信封（加密后的全部业务数据）
  attachments/<附件ID>         上传资料的原文件
```

## 二、为什么需要 CORS 中转？

浏览器里直接 `fetch` 其他域名的 WebDAV 接口时，服务必须返回正确的 CORS 响应头，否则请求会被浏览器拦截：

- 多数 WebDAV 服务（包括 Nextcloud 默认配置、坚果云等）**默认不返回 CORS 头**；
- ownCloud oCIS 等部分服务可以由管理员配置允许的来源；
- 自建的 Alist、rclone 等也可以通过反向代理追加响应头。

### 方案 A：部署 Cloudflare Worker 中转（推荐，免费）

仓库内 [workers/webdav-cors-proxy](../workers/webdav-cors-proxy/README.md) 是一个**无状态** Worker：不保存任何数据，只转发请求并补充 CORS 头。

```bash
cd workers/webdav-cors-proxy
npx wrangler login
npx wrangler deploy
```

把输出的 `https://...workers.dev` 地址填到「系统设置」的「WebDAV 中转地址」。

部署后请到 Cloudflare 控制台收紧变量：

- `ALLOWED_ORIGIN`：改成你部署问项站点的地址（如 `https://your-name.github.io`）；
- `ALLOWED_HOSTS`：填入你的 WebDAV 主机（如 `dav.jianguoyun.com`）。

### 方案 B：WebDAV 服务端自行加 CORS 头

如果你管理 WebDAV 服务器（或它的反向代理），对 `OPTIONS`、`GET`、`PUT`、`DELETE`、`HEAD`、`PROPFIND`、`MKCOL` 返回：

```
Access-Control-Allow-Origin: https://你的问项站点
Access-Control-Allow-Methods: GET, PUT, DELETE, HEAD, OPTIONS, PROPFIND, MKCOL
Access-Control-Allow-Headers: Authorization, Content-Type, Depth, Overwrite
Access-Control-Expose-Headers: ETag, DAV, Content-Length
```

之后不需要填写中转地址。

### 方案 C：原生套壳应用

未来通过 Tauri / Capacitor 打包的桌面与移动应用直接发请求，不受浏览器 CORS 限制，可直连任意 WebDAV。

## 三、同步流程与冲突处理

1. 在「系统设置 → WebDAV 同步」填写 WebDAV 信息后点击「测试连接」，通过后「保存」并「立即同步」。
2. 每次同步比较三个修订号：本地修订号、上次同步时的远端修订号、远端当前修订号：
   - 本地无改动、远端有更新 → **拉取**远端数据；
   - 本地有改动、远端未变 → 先上传新增附件，再 **推送**数据信封；
   - 双方都有改动 → **冲突**，弹出冲突确认框，逐项列出差异，由你选择「保留本地」或「使用云端」；
   - 远端为空 → 首次推送本地数据。
3. 顶栏右侧的同步状态胶囊显示当前状态（已同步 / 同步中 / 未配置 / 出错等），点击可跳到同步设置。
4. 本次同步成功后，「系统设置」显示「上次同步」时间。
5. 「修改后自动同步」默认开启：数据修改停止约 5 秒后自动同步，两次自动同步至少间隔 60 秒；失败时按 30 秒、2 分钟、5 分钟退避重试，最多 3 次，顶栏同步状态会如实提示。可在「系统设置 → WebDAV 同步」中关闭。

冲突弹窗里的差异由 `diffAppData` 计算，只列出数量变化的实体类别与具体条目，便于快速判断。

## 四、端到端加密

同步默认开启端到端加密：

- 在「系统设置 → WebDAV 同步 → 端到端加密」输入**加密口令**并确认开启；
- 口令经 PBKDF2-SHA256（250,000 次迭代 + 随机盐）派生 AES-GCM 256 位密钥，只保存在当前设备的浏览器中；
- 上传的 `data.askproj` 中 `encrypted: true`，载荷为 `ASK1` 密文；附件同样加密后上传。

注意事项：

- **口令丢失后云端数据无法恢复**，请务必牢记；本机数据不受影响，可重新开启加密并推送覆盖云端。
- 在新设备上开启同步时，如果远端数据已加密，应用会提示输入口令解锁；输入错误会提示无法解密。
- 关闭加密会要求确认，之后上传的数据为明文信封（带 `encrypted: false`）。
- 忘记口令或怀疑泄露时，可在「系统设置」中关闭加密后重新开启（会生成新盐与新密钥）。

## 五、常见问题

**测试连接失败**：先检查地址是否包含协议与结尾斜杠、账号/应用密码是否正确；若浏览器控制台报 CORS 错误，请部署中转 Worker 并填写中转地址。

**拉取时提示需要口令**：远端数据启用了端到端加密，请输入开启加密时设置的口令。

**冲突时如何查看差异**：冲突弹窗会直接列出本地与云端的差异条目，再选择保留哪一方。

**附件较大**：默认单文件上限 20MB；同步时附件逐个上传，失败会提示错误并保留本地数据。