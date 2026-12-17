/**
 * 问项 AskProject · WebDAV CORS 中转（Cloudflare Worker）
 *
 * 无状态：不读写任何存储，只把浏览器发出的请求转发到 X-Target-Url 指定的 WebDAV 地址，
 * 并把响应原样回传（附上 CORS 头），用于绕开 WebDAV 服务默认不返回 CORS 头的问题。
 *
 * 环境变量（wrangler.toml [vars]）：
 *  - ALLOWED_ORIGIN  允许的来源，逗号分隔或 "*"
 *  - ALLOWED_HOSTS   允许的目标主机，逗号分隔；留空不限制
 */

const ALLOW_METHODS = 'GET, PUT, DELETE, HEAD, OPTIONS, PROPFIND, MKCOL, COPY, MOVE, LOCK, UNLOCK';

const ALLOW_HEADERS = [
  'Authorization',
  'Content-Type',
  'Depth',
  'Destination',
  'If-Match',
  'If-None-Match',
  'If-Modified-Since',
  'If-Unmodified-Since',
  'Overwrite',
  'X-Target-Url',
  'X-Requested-With',
].join(', ');

const EXPOSE_HEADERS = 'ETag, DAV, Content-Length, Content-Type, Last-Modified, Location';

// 逐跳头与不应透传的请求头
const STRIP_REQUEST_HEADERS = new Set([
  'host',
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
  'x-target-url',
  'x-real-ip',
  'x-forwarded-for',
  'x-forwarded-proto',
  'cf-connecting-ip',
  'cf-ipcountry',
  'cf-ray',
  'cf-visitor',
  'cf-worker',
  'origin',
  'referer',
]);

// 不应透传的响应头（fetch 会自动解压，content-encoding/content-length 可能失真）
const STRIP_RESPONSE_HEADERS = new Set([
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
  'content-encoding',
  'content-length',
  'access-control-allow-origin',
  'access-control-allow-methods',
  'access-control-allow-headers',
  'access-control-expose-headers',
  'access-control-max-age',
]);

function corsHeaders(env, request) {
  const configured = (env && env.ALLOWED_ORIGIN) || '*';
  const origin = request.headers.get('Origin') || '';
  let allowOrigin = '*';
  if (configured !== '*') {
    const list = configured
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (list.includes(origin)) allowOrigin = origin;
    else allowOrigin = list[0] || 'null';
  }
  return {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Methods': ALLOW_METHODS,
    'Access-Control-Allow-Headers': ALLOW_HEADERS,
    'Access-Control-Expose-Headers': EXPOSE_HEADERS,
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

function hostAllowed(target, env) {
  const raw = (env && env.ALLOWED_HOSTS) || '';
  const list = raw
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  if (list.length === 0) return true;
  const host = target.hostname.toLowerCase();
  return list.some((allowed) => host === allowed || host.endsWith(`.${allowed}`));
}

function jsonError(status, code, message, cors) {
  return new Response(JSON.stringify({ error: code, message }), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...cors },
  });
}

export default {
  async fetch(request, env) {
    const cors = corsHeaders(env, request);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: cors });
    }

    const rawTarget = request.headers.get('X-Target-Url');
    if (!rawTarget) {
      return jsonError(400, 'missing_target', '缺少 X-Target-Url 请求头', cors);
    }

    let target;
    try {
      target = new URL(rawTarget);
    } catch {
      return jsonError(400, 'invalid_target', 'X-Target-Url 不是合法的 URL', cors);
    }
    if (target.protocol !== 'http:' && target.protocol !== 'https:') {
      return jsonError(400, 'invalid_target', '仅支持 http/https 目标', cors);
    }
    if (!hostAllowed(target, env)) {
      return jsonError(403, 'host_not_allowed', '目标主机不在 ALLOWED_HOSTS 白名单中', cors);
    }

    const headers = new Headers();
    for (const [key, value] of request.headers) {
      if (!STRIP_REQUEST_HEADERS.has(key.toLowerCase())) headers.set(key, value);
    }

    const method = request.method.toUpperCase();
    const hasBody = method !== 'GET' && method !== 'HEAD';
    const init = {
      method,
      headers,
      redirect: 'manual',
      body: hasBody ? request.body : undefined,
    };

    let upstream;
    try {
      upstream = await fetch(target.toString(), init);
    } catch (err) {
      const detail = err && err.message ? err.message : 'unknown error';
      return jsonError(502, 'upstream_unreachable', `无法连接目标 WebDAV 服务：${detail}`, cors);
    }

    const outHeaders = new Headers();
    for (const [key, value] of upstream.headers) {
      if (!STRIP_RESPONSE_HEADERS.has(key.toLowerCase())) outHeaders.set(key, value);
    }
    for (const [key, value] of Object.entries(cors)) outHeaders.set(key, value);

    const nullBodyStatus = upstream.status === 204 || upstream.status === 205 || upstream.status === 304;
    return new Response(nullBodyStatus ? null : upstream.body, {
      status: upstream.status,
      statusText: upstream.statusText,
      headers: outHeaders,
    });
  },
};