import { bytesToBase64, utf8Encode } from '../storage/crypto';
import { SyncError } from './errors';
import type { SyncAdapter } from './types';

export interface WebDavConfig {
  /** WebDAV 根地址，例如 https://dav.jianguoyun.com/dav/ */
  baseUrl: string;
  username: string;
  /** 推荐使用应用密码 */
  password: string;
  /** 可选：Cloudflare Worker 跨域中转地址 */
  relayUrl?: string;
}

function joinUrl(base: string, path: string): string {
  return `${base.replace(/\/+$/, '')}/${path.replace(/^\/+/, '')}`;
}

function basicAuth(username: string, password: string): string {
  return `Basic ${bytesToBase64(utf8Encode(`${username}:${password}`))}`;
}

/**
 * 浏览器可用的 WebDAV 适配器。
 * 直连时要求服务端允许跨域；配置 relayUrl 后所有请求经中转 Worker 转发（X-Target-Url 头携带目标地址）。
 */
export class WebDavAdapter implements SyncAdapter {
  private readonly fetchImpl: typeof fetch;

  constructor(
    private readonly config: WebDavConfig,
    fetchImpl?: typeof fetch,
  ) {
    this.fetchImpl = fetchImpl ?? ((input, init) => globalThis.fetch(input, init));
  }

  private async request(
    method: string,
    path: string,
    opts: { body?: BodyInit; headers?: Record<string, string> } = {},
  ): Promise<Response> {
    if (!this.config.baseUrl?.trim()) throw new SyncError('NOT_CONFIGURED', '尚未配置 WebDAV 地址');
    const target = joinUrl(this.config.baseUrl, path);
    const headers: Record<string, string> = {
      Authorization: basicAuth(this.config.username, this.config.password),
      ...opts.headers,
    };
    let url = target;
    const relay = this.config.relayUrl?.trim();
    if (relay) {
      url = relay;
      headers['X-Target-Url'] = target;
    }
    let res: Response;
    try {
      res = await this.fetchImpl(url, { method, headers, body: opts.body });
    } catch (err) {
      throw new SyncError('NETWORK_ERROR', `网络请求失败：${err instanceof Error ? err.message : String(err)}`);
    }
    return res;
  }

  private fail(method: string, path: string, res: Response): never {
    throw new SyncError('HTTP_ERROR', `WebDAV ${method} ${path} 失败（HTTP ${res.status}）`, {
      status: res.status,
    });
  }

  async getText(path: string): Promise<string | null> {
    const res = await this.request('GET', path);
    if (res.status === 404) return null;
    if (!res.ok) this.fail('GET', path, res);
    return res.text();
  }

  async putText(path: string, content: string): Promise<void> {
    const res = await this.request('PUT', path, {
      body: content,
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
    });
    if (!res.ok) this.fail('PUT', path, res);
  }

  async delete(path: string): Promise<void> {
    const res = await this.request('DELETE', path);
    if (!res.ok && res.status !== 404) this.fail('DELETE', path, res);
  }

  async getBytes(path: string): Promise<Uint8Array | null> {
    const res = await this.request('GET', path);
    if (res.status === 404) return null;
    if (!res.ok) this.fail('GET', path, res);
    return new Uint8Array(await res.arrayBuffer());
  }

  async putBytes(path: string, bytes: Uint8Array): Promise<void> {
    const copy = new Uint8Array(bytes.length);
    copy.set(bytes);
    const res = await this.request('PUT', path, {
      body: copy.buffer,
      headers: { 'Content-Type': 'application/octet-stream' },
    });
    if (!res.ok) this.fail('PUT', path, res);
  }

  async ensureCollection(path: string): Promise<void> {
    const segments = path.split('/').filter(Boolean);
    let current = '';
    for (const segment of segments) {
      current = current ? `${current}/${segment}` : segment;
      const res = await this.request('MKCOL', current);
      // 已存在（405）、重定向（301/302）或已创建（2xx）都视为成功
      if (!res.ok && res.status !== 405 && res.status !== 301 && res.status !== 302 && res.status !== 409) {
        this.fail('MKCOL', current, res);
      }
    }
  }

  /** 测试连接：尝试确保同步根目录存在。 */
  async ping(root = 'askproject'): Promise<void> {
    await this.ensureCollection(root);
  }
}