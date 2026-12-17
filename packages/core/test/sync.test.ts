import { describe, expect, it } from 'vitest';
import {
  assertEnvelope,
  ATTACHMENTS_DIR,
  base64ToBytes,
  bytesToBase64,
  createEmptyData,
  decodeEnvelope,
  deriveVaultKey,
  encodeEnvelope,
  encryptBytes,
  randomBytes,
  SNAPSHOT_FILE,
  SYNC_FORMAT,
  SYNC_ROOT,
  SYNC_VERSION,
  SyncEngine,
  SyncError,
  utf8Encode,
  WebDavAdapter,
} from '../src';
import type { AppData, BlobStore, RemoteEnvelope, SyncAdapter, SyncHost } from '../src';
import { makeData, makePerson, NOW } from './helpers';

describe('同步信封', () => {
  const data = makeData({
    people: [makePerson({ id: 'p1', name: '张三', skills: ['TS'], department: '研发' })],
  });

  it('明文信封编码与解码往返', async () => {
    const env = await encodeEnvelope({ data, revision: 3, deviceId: 'dev_1', key: null, salt: null, now: NOW });
    expect(env).toMatchObject({
      format: SYNC_FORMAT,
      version: SYNC_VERSION,
      revision: 3,
      deviceId: 'dev_1',
      updatedAt: NOW,
      encrypted: false,
    });
    expect(env.salt).toBeUndefined();
    expect(JSON.parse(Buffer.from(base64ToBytes(env.payload)).toString('utf8')).people[0].name).toBe('张三');
    const decoded = await decodeEnvelope(env, null);
    expect(decoded.people).toEqual(data.people);
    expect(decoded.schemaVersion).toBe(1);
  });

  it('加密信封需要盐；有密钥时载荷不可读，正确密钥可解出数据', async () => {
    const key = await deriveVaultKey('pw', randomBytes(16), 1000);
    await expect(
      encodeEnvelope({ data, revision: 1, deviceId: 'd', key, salt: null, now: NOW }),
    ).rejects.toMatchObject({ code: 'MISSING_SALT' });

    const env = await encodeEnvelope({ data, revision: 2, deviceId: 'd', key, salt: 'c2FsdA==', now: NOW });
    expect(env.encrypted).toBe(true);
    expect(env.salt).toBe('c2FsdA==');
    expect(env.payload).not.toContain('张三');
    const cipher = base64ToBytes(env.payload);
    expect(String.fromCharCode(...cipher.slice(0, 4))).toBe('ASK1');

    const decoded = await decodeEnvelope(env, key);
    expect(decoded.people[0].name).toBe('张三');

    await expect(decodeEnvelope(env, null)).rejects.toMatchObject({ code: 'NEED_PASSPHRASE', details: { salt: 'c2FsdA==' } });

    const wrongKey = await deriveVaultKey('wrong', randomBytes(16), 1000);
    await expect(decodeEnvelope(env, wrongKey)).rejects.toMatchObject({ code: 'DECRYPT_FAILED' });
  });

  it('校验信封结构：非对象、格式错误、版本过高、缺字段', () => {
    const base: RemoteEnvelope = {
      format: SYNC_FORMAT,
      version: SYNC_VERSION,
      revision: 1,
      deviceId: 'd',
      updatedAt: NOW,
      encrypted: false,
      payload: '',
    };
    expect(() => assertEnvelope(base)).not.toThrow();
    for (const bad of [null, undefined, 'x', 1]) {
      expect(() => assertEnvelope(bad)).toThrowError(SyncError);
    }
    expect(() => assertEnvelope({ ...base, format: 'other' })).toThrowError(/格式不匹配/);
    expect(() => assertEnvelope({ ...base, version: SYNC_VERSION + 1 })).toThrowError(/版本过高/);
    expect(() => assertEnvelope({ ...base, version: '1' })).toThrowError(/版本过高|缺少必要字段/);
    expect(() => assertEnvelope({ ...base, revision: '1' })).toThrowError(/缺少必要字段/);
    expect(() => assertEnvelope({ ...base, payload: 1 })).toThrowError(/缺少必要字段/);
    expect(() => assertEnvelope({ ...base, encrypted: 'no' })).toThrowError(/缺少必要字段/);
  });

  it('损坏的载荷与内容抛出 INVALID_ENVELOPE', async () => {
    const base: RemoteEnvelope = {
      format: SYNC_FORMAT,
      version: SYNC_VERSION,
      revision: 1,
      deviceId: 'd',
      updatedAt: NOW,
      encrypted: false,
      payload: '',
    };
    await expect(decodeEnvelope({ ...base, payload: '不是base64!!' }, null)).rejects.toMatchObject({
      code: 'INVALID_ENVELOPE',
    });
    await expect(decodeEnvelope({ ...base, payload: bytesToBase64(utf8Encode('not json')) }, null)).rejects.toMatchObject({
      code: 'INVALID_ENVELOPE',
    });
  });

  it('decodeEnvelope 会为缺失字段补默认值', async () => {
    const partial = { people: [{ name: '无结构' }] };
    const env: RemoteEnvelope = {
      format: SYNC_FORMAT,
      version: SYNC_VERSION,
      revision: 1,
      deviceId: 'd',
      updatedAt: NOW,
      encrypted: false,
      payload: bytesToBase64(utf8Encode(JSON.stringify(partial))),
    };
    const decoded = await decodeEnvelope(env, null);
    expect(decoded.schemaVersion).toBe(1);
    expect(decoded.people).toHaveLength(1);
    expect(decoded.projects).toEqual([]);
    expect(decoded.customFields).toEqual([]);
    expect(decoded.attachments).toEqual([]);
    expect(typeof decoded.updatedAt).toBe('string');

    const emptyEnv = { ...env, payload: bytesToBase64(utf8Encode('null')) };
    const emptyDecoded = await decodeEnvelope(emptyEnv, null);
    expect(emptyDecoded.people).toEqual([]);
  });
});

class MemoryAdapter implements SyncAdapter {
  texts = new Map<string, string>();
  bytes = new Map<string, Uint8Array>();
  collections: string[] = [];

  async getText(path: string): Promise<string | null> {
    return this.texts.get(path) ?? null;
  }
  async putText(path: string, content: string): Promise<void> {
    this.texts.set(path, content);
  }
  async delete(path: string): Promise<void> {
    this.texts.delete(path);
    this.bytes.delete(path);
  }
  async getBytes(path: string): Promise<Uint8Array | null> {
    return this.bytes.get(path) ?? null;
  }
  async putBytes(path: string, bytes: Uint8Array): Promise<void> {
    this.bytes.set(path, new Uint8Array(bytes));
  }
  async ensureCollection(path: string): Promise<void> {
    this.collections.push(path);
  }
}

class MemoryBlobs implements BlobStore {
  blobs = new Map<string, Blob>();
  async getAttachmentBlob(id: string): Promise<Blob | null> {
    return this.blobs.get(id) ?? null;
  }
  async putAttachmentBlob(id: string, blob: Blob): Promise<void> {
    this.blobs.set(id, blob);
  }
}

function makeHost(init: {
  data?: AppData;
  revision?: number;
  lastSynced?: number;
  key?: CryptoKey | null;
  salt?: string | null;
  hasLocalData?: boolean;
}) {
  let data = init.data ?? createEmptyData(NOW);
  let revision = init.revision ?? 0;
  let lastSynced = init.lastSynced ?? 0;
  let appliedRemote: { data: AppData; revision: number } | null = null;
  const host: SyncHost = {
    getData: () => data,
    getLocalRevision: () => revision,
    getLastSyncedRevision: () => lastSynced,
    setLastSyncedRevision: async (rev) => {
      lastSynced = rev;
    },
    applyRemote: async (remoteData, remoteRevision) => {
      data = remoteData;
      revision = remoteRevision;
      appliedRemote = { data: remoteData, revision: remoteRevision };
    },
    getKey: () => init.key ?? null,
    getSalt: () => init.salt ?? null,
    hasLocalData: () => init.hasLocalData ?? (data.people.length > 0 || data.projects.length > 0),
    deviceId: 'dev_test',
  };
  return {
    host,
    getData: () => data,
    getRevision: () => revision,
    getLastSynced: () => lastSynced,
    getAppliedRemote: () => appliedRemote,
  };
}

const localData = makeData({
  people: [makePerson({ id: 'p1', name: '张三', department: '研发' })],
  attachments: [
    { id: 'att1', name: '简历.txt', mime: 'text/plain', size: 5, uploadedAt: NOW, parsed: true },
  ],
});

describe('SyncEngine', () => {
  it('远端为空且本地无数据 → up-to-date', async () => {
    const adapter = new MemoryAdapter();
    const blobs = new MemoryBlobs();
    const h = makeHost({});
    const engine = new SyncEngine(adapter, h.host, blobs);
    expect(await engine.sync()).toEqual({ status: 'up-to-date' });
    expect(adapter.texts.size).toBe(0);
  });

  it('远端为空且本地有数据 → 首次推送：创建目录、上传附件与信封并记录修订号', async () => {
    const adapter = new MemoryAdapter();
    const blobs = new MemoryBlobs();
    blobs.blobs.set('att1', new Blob(['hello'], { type: 'text/plain' }));
    const h = makeHost({ data: localData, revision: 4 });
    const engine = new SyncEngine(adapter, h.host, blobs);
    const res = await engine.sync();
    expect(res).toEqual({ status: 'pushed', revision: 4 });
    expect(adapter.collections).toEqual([SYNC_ROOT, ATTACHMENTS_DIR]);
    expect(adapter.texts.has(SNAPSHOT_FILE)).toBe(true);
    expect(h.getLastSynced()).toBe(4);
    expect(adapter.bytes.has('askproject/attachments/att1')).toBe(true);
    expect(await engine.fetchRemote()).toMatchObject({ format: SYNC_FORMAT, revision: 4, encrypted: false });
  });

  it('推送时跳过不存在的本地附件文件', async () => {
    const adapter = new MemoryAdapter();
    const blobs = new MemoryBlobs();
    const h = makeHost({ data: localData, revision: 1 });
    const engine = new SyncEngine(adapter, h.host, blobs);
    await engine.sync();
    expect(adapter.bytes.size).toBe(0);
    expect(adapter.texts.size).toBe(1);
  });

  it('修订号一致 → up-to-date', async () => {
    const adapter = new MemoryAdapter();
    const blobs = new MemoryBlobs();
    const h = makeHost({ data: localData, revision: 4 });
    const engine = new SyncEngine(adapter, h.host, blobs);
    await engine.sync();
    adapter.collections = [];
    const second = await engine.sync();
    expect(second).toEqual({ status: 'up-to-date' });
    expect(adapter.collections).toEqual([]);
  });

  it('本地未改、远端有更新 → 拉取并下载缺少的附件', async () => {
    const adapter = new MemoryAdapter();
    const blobs = new MemoryBlobs();
    const remoteData = makeData({
      people: [makePerson({ id: 'p2', name: '远端人' })],
      attachments: [{ id: 'attR', name: '远端.pdf', mime: 'application/pdf', size: 4, uploadedAt: NOW, parsed: false }],
    });
    const env = await encodeEnvelope({ data: remoteData, revision: 6, deviceId: 'dev_other', key: null, salt: null, now: NOW });
    adapter.texts.set(SNAPSHOT_FILE, JSON.stringify(env));
    adapter.bytes.set('askproject/attachments/attR', utf8Encode('%PDF'));

    const h = makeHost({ revision: 2, lastSynced: 2 });
    const engine = new SyncEngine(adapter, h.host, blobs);
    const res = await engine.sync();
    expect(res).toEqual({ status: 'pulled', revision: 6 });
    expect(h.getRevision()).toBe(6);
    expect(h.getLastSynced()).toBe(6);
    expect(h.getData().people[0].name).toBe('远端人');
    expect(h.getAppliedRemote()).toMatchObject({ revision: 6 });
    expect(blobs.blobs.has('attR')).toBe(true);
    expect(await blobs.blobs.get('attR')!.text()).toBe('%PDF');
    expect(blobs.blobs.get('attR')!.type).toBe('application/pdf');
  });

  it('拉取时跳过已存在的附件与远端缺失的附件', async () => {
    const adapter = new MemoryAdapter();
    const blobs = new MemoryBlobs();
    blobs.blobs.set('attA', new Blob(['local']));
    const remoteData = makeData({
      people: [],
      projects: [makeProjectLite()],
      attachments: [
        { id: 'attA', name: 'A', mime: '', size: 1, uploadedAt: NOW, parsed: false },
        { id: 'attB', name: 'B', mime: '', size: 1, uploadedAt: NOW, parsed: false },
      ],
    });
    const env = await encodeEnvelope({ data: remoteData, revision: 3, deviceId: 'x', key: null, salt: null, now: NOW });
    adapter.texts.set(SNAPSHOT_FILE, JSON.stringify(env));
    const h = makeHost({ revision: 0, lastSynced: 0 });
    const engine = new SyncEngine(adapter, h.host, blobs);
    const res = await engine.sync();
    expect(res).toEqual({ status: 'pulled', revision: 3 });
    expect(await blobs.blobs.get('attA')!.text()).toBe('local');
    expect(blobs.blobs.has('attB')).toBe(false);
  });

  it('本地有改、远端未变 → 推送新修订号', async () => {
    const adapter = new MemoryAdapter();
    const blobs = new MemoryBlobs();
    const remoteEnv = await encodeEnvelope({
      data: makeData(),
      revision: 2,
      deviceId: 'x',
      key: null,
      salt: null,
      now: NOW,
    });
    adapter.texts.set(SNAPSHOT_FILE, JSON.stringify(remoteEnv));
    const h = makeHost({ data: localData, revision: 3, lastSynced: 2 });
    const engine = new SyncEngine(adapter, h.host, blobs);
    const res = await engine.sync();
    expect(res).toEqual({ status: 'pushed', revision: 3 });
    expect(h.getLastSynced()).toBe(3);
    expect((await engine.fetchRemote())?.revision).toBe(3);
    expect(h.getAppliedRemote()).toBeNull();
  });

  it('双方都有改动 → conflict；resolveConflict(local) 覆盖远端，resolveConflict(remote) 采纳远端', async () => {
    const adapter = new MemoryAdapter();
    const blobs = new MemoryBlobs();
    const remoteData = makeData({ people: [makePerson({ id: 'pR', name: '远端人' })] });
    adapter.texts.set(
      SNAPSHOT_FILE,
      JSON.stringify(
        await encodeEnvelope({ data: remoteData, revision: 5, deviceId: 'x', key: null, salt: null, now: NOW }),
      ),
    );

    // 选择保留本地
    const h1 = makeHost({ data: localData, revision: 4, lastSynced: 3 });
    const engine1 = new SyncEngine(adapter, h1.host, blobs);
    const res = await engine1.sync();
    expect(res.status).toBe('conflict');
    if (res.status === 'conflict') {
      expect(res.remote.revision).toBe(5);
      expect(res.remoteData.people[0].name).toBe('远端人');
      const resolved = await engine1.resolveConflict(res.remote, 'local');
      expect(resolved).toEqual({ status: 'pushed', revision: 4 });
      expect(h1.getLastSynced()).toBe(4);
      expect((await engine1.fetchRemote())?.revision).toBe(4);
    }
    const pushed = JSON.parse(adapter.texts.get(SNAPSHOT_FILE)!);
    expect(pushed.revision).toBe(4);

    // 选择使用远端
    const h2 = makeHost({ data: localData, revision: 4, lastSynced: 3 });
    const engine2 = new SyncEngine(adapter, h2.host, blobs);
    // 现在远端修订号 4 == 本地 4 → up-to-date；把远端改回 5 构造冲突
    adapter.texts.set(
      SNAPSHOT_FILE,
      JSON.stringify(
        await encodeEnvelope({ data: remoteData, revision: 5, deviceId: 'x', key: null, salt: null, now: NOW }),
      ),
    );
    const res2 = await engine2.sync();
    expect(res2.status).toBe('conflict');
    if (res2.status === 'conflict') {
      const resolved = await engine2.resolveConflict(res2.remote, 'remote');
      expect(resolved).toEqual({ status: 'pulled', revision: 5 });
      expect(h2.getData().people[0].name).toBe('远端人');
      expect(h2.getLastSynced()).toBe(5);
    }
  });

  it('端到端加密：推送加密附件与信封，新设备用正确密钥拉取解密', async () => {
    const adapter = new MemoryAdapter();
    const saltBytes = randomBytes(16);
    const salt = bytesToBase64(saltBytes);
    const key = await deriveVaultKey('my-pass', saltBytes, 1000);

    const blobs1 = new MemoryBlobs();
    blobs1.blobs.set('att1', new Blob(['hello'], { type: 'text/plain' }));
    const h1 = makeHost({ data: localData, revision: 2, key, salt });
    const engine1 = new SyncEngine(adapter, h1.host, blobs1);
    expect(await engine1.sync()).toEqual({ status: 'pushed', revision: 2 });

    // 远端信封与附件均为密文
    const pushedEnvelope = JSON.parse(adapter.texts.get(SNAPSHOT_FILE)!) as RemoteEnvelope;
    expect(pushedEnvelope.encrypted).toBe(true);
    expect(pushedEnvelope.salt).toBe(salt);
    expect(pushedEnvelope.payload).not.toContain('张三');
    const storedAttachment = adapter.bytes.get('askproject/attachments/att1')!;
    expect(String.fromCharCode(...storedAttachment.slice(0, 4))).toBe('ASK1');

    // 新设备拉取
    const blobs2 = new MemoryBlobs();
    const h2 = makeHost({ revision: 0, lastSynced: 0, key, salt });
    const engine2 = new SyncEngine(adapter, h2.host, blobs2);
    const res = await engine2.sync();
    expect(res).toEqual({ status: 'pulled', revision: 2 });
    expect(h2.getData().people[0].name).toBe('张三');
    expect(await blobs2.blobs.get('att1')!.text()).toBe('hello');

    // 没有密钥的新设备：提示需要口令
    const blobs3 = new MemoryBlobs();
    const h3 = makeHost({ revision: 0, lastSynced: 0, key: null, salt: null });
    const engine3 = new SyncEngine(adapter, h3.host, blobs3);
    await expect(engine3.sync()).rejects.toMatchObject({ code: 'NEED_PASSPHRASE', details: { salt } });
  });

  it('加密同步：附件解密失败时抛出 DECRYPT_FAILED', async () => {
    const adapter = new MemoryAdapter();
    const salt = 'c2FsdA==';
    const key = await deriveVaultKey('pass', randomBytes(16), 1000);
    const remoteData = makeData({
      attachments: [{ id: 'bad', name: 'bad.bin', mime: '', size: 3, uploadedAt: NOW, parsed: false }],
    });
    adapter.texts.set(
      SNAPSHOT_FILE,
      JSON.stringify(await encodeEnvelope({ data: remoteData, revision: 2, deviceId: 'x', key, salt, now: NOW })),
    );
    // 附件是乱码密文
    adapter.bytes.set('askproject/attachments/bad', new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20]));
    const blobs = new MemoryBlobs();
    const h = makeHost({ revision: 0, lastSynced: 0, key, salt });
    const engine = new SyncEngine(adapter, h.host, blobs);
    await expect(engine.sync()).rejects.toMatchObject({ code: 'DECRYPT_FAILED' });
  });

  it('加密同步：伪造的附件密文头也被判为解密失败', async () => {
    const adapter = new MemoryAdapter();
    const salt = 'c2FsdA==';
    const key = await deriveVaultKey('pass', randomBytes(16), 1000);
    const remoteData = makeData({
      attachments: [{ id: 'fake', name: 'fake.bin', mime: '', size: 3, uploadedAt: NOW, parsed: false }],
    });
    adapter.texts.set(
      SNAPSHOT_FILE,
      JSON.stringify(await encodeEnvelope({ data: remoteData, revision: 2, deviceId: 'x', key, salt, now: NOW })),
    );
    adapter.bytes.set('askproject/attachments/fake', await encryptBytes(key, utf8Encode('x')));
    // 用另一把密钥加密的附件，在当前密钥下解密失败
    const otherKey = await deriveVaultKey('other', randomBytes(16), 1000);
    adapter.bytes.set('askproject/attachments/fake', await encryptBytes(otherKey, utf8Encode('x')));
    const blobs = new MemoryBlobs();
    const h = makeHost({ revision: 0, lastSynced: 0, key, salt });
    const engine = new SyncEngine(adapter, h.host, blobs);
    await expect(engine.sync()).rejects.toMatchObject({ code: 'DECRYPT_FAILED' });
  });

  it('远端内容损坏或格式不匹配时抛出 INVALID_ENVELOPE', async () => {
    const adapter = new MemoryAdapter();
    const blobs = new MemoryBlobs();
    const h = makeHost({ revision: 1, lastSynced: 0 });
    const engine = new SyncEngine(adapter, h.host, blobs);

    adapter.texts.set(SNAPSHOT_FILE, '{not json');
    await expect(engine.sync()).rejects.toMatchObject({ code: 'INVALID_ENVELOPE' });

    adapter.texts.set(SNAPSHOT_FILE, JSON.stringify({ format: 'wrong', version: 1, revision: 1 }));
    await expect(engine.sync()).rejects.toMatchObject({ code: 'INVALID_ENVELOPE' });
  });

  it('支持自定义同步根目录并去除末尾斜杠', async () => {
    const adapter = new MemoryAdapter();
    const blobs = new MemoryBlobs();
    blobs.blobs.set('att1', new Blob(['x']));
    const h = makeHost({ data: localData, revision: 1 });
    const engine = new SyncEngine(adapter, h.host, blobs, { root: 'custom-root/', now: () => NOW });
    await engine.sync();
    expect(adapter.collections).toEqual(['custom-root', 'custom-root/attachments']);
    expect(adapter.texts.has('custom-root/data.askproj')).toBe(true);
    expect(adapter.bytes.has('custom-root/attachments/att1')).toBe(true);
  });
});

function makeProjectLite() {
  return makeData().projects[0] ?? {
    id: 'j1',
    name: '项目',
    description: '',
    status: 'active',
    memberIds: [],
    createdAt: NOW,
    updatedAt: NOW,
  };
}

describe('WebDavAdapter', () => {
  type Call = { url: string; init?: RequestInit };

  function mockFetch(handler: (url: string, init?: RequestInit) => Response | Promise<Response>) {
    const calls: Call[] = [];
    const impl = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      calls.push({ url, init });
      return handler(url, init);
    }) as typeof fetch;
    return { calls, impl };
  }

  const config = { baseUrl: 'https://dav.example.com/dav/', username: 'alice', password: 'p@ss' };

  it('未配置地址时抛出 NOT_CONFIGURED', async () => {
    const adapter = new WebDavAdapter({ baseUrl: '  ', username: '', password: '' }, mockFetch(() => new Response('')).impl);
    await expect(adapter.getText('a')).rejects.toMatchObject({ code: 'NOT_CONFIGURED' });
  });

  it('getText：携带 Basic 认证，404 返回 null，非 2xx 抛出 HTTP_ERROR', async () => {
    const { calls, impl } = mockFetch((url) => {
      if (url.endsWith('/missing')) return new Response('', { status: 404 });
      if (url.endsWith('/forbidden')) return new Response('', { status: 403 });
      return new Response('{"ok":true}', { status: 200 });
    });
    const adapter = new WebDavAdapter(config, impl);
    expect(await adapter.getText('askproject/data.askproj')).toBe('{"ok":true}');
    expect(await adapter.getText('missing')).toBeNull();
    await expect(adapter.getText('forbidden')).rejects.toMatchObject({ code: 'HTTP_ERROR', details: { status: 403 } });

    expect(calls[0].url).toBe('https://dav.example.com/dav/askproject/data.askproj');
    expect(calls[0].init?.method).toBe('GET');
    const headers = calls[0].init?.headers as Record<string, string>;
    expect(headers.Authorization).toBe(`Basic ${Buffer.from('alice:p@ss', 'utf8').toString('base64')}`);
  });

  it('配置中转地址后请求发往中转，并通过 X-Target-Url 携带目标地址', async () => {
    const { calls, impl } = mockFetch(() => new Response('ok'));
    const adapter = new WebDavAdapter(
      { ...config, baseUrl: 'https://dav.example.com/dav', relayUrl: ' https://relay.example.workers.dev ' },
      impl,
    );
    await adapter.getText('/askproject/data.askproj');
    expect(calls[0].url).toBe('https://relay.example.workers.dev');
    const headers = calls[0].init?.headers as Record<string, string>;
    expect(headers['X-Target-Url']).toBe('https://dav.example.com/dav/askproject/data.askproj');
    expect(headers.Authorization).toContain('Basic ');
  });

  it('putText 发送 JSON 正文，失败抛出 HTTP_ERROR', async () => {
    const { calls, impl } = mockFetch(() => new Response('', { status: 201 }));
    const adapter = new WebDavAdapter(config, impl);
    await adapter.putText('askproject/data.askproj', '{"a":1}');
    expect(calls[0].init?.method).toBe('PUT');
    expect(calls[0].init?.body).toBe('{"a":1}');
    expect((calls[0].init?.headers as Record<string, string>)['Content-Type']).toBe('application/json; charset=utf-8');

    const failing = new WebDavAdapter(config, mockFetch(() => new Response('', { status: 507 })).impl);
    await expect(failing.putText('x', 'y')).rejects.toMatchObject({ code: 'HTTP_ERROR', details: { status: 507 } });
  });

  it('getBytes / putBytes 读写二进制', async () => {
    const { calls, impl } = mockFetch((_url, init) => {
      if (init?.method === 'GET') return new Response(new Uint8Array([1, 2, 3]));
      return new Response(null, { status: 204 });
    });
    const adapter = new WebDavAdapter(config, impl);
    expect([...(await adapter.getBytes('a'))!]).toEqual([1, 2, 3]);
    const body = new Uint8Array([9, 8, 7]);
    await adapter.putBytes('b', body);
    expect(calls[1].init?.method).toBe('PUT');
    expect((calls[1].init?.headers as Record<string, string>)['Content-Type']).toBe('application/octet-stream');
    expect([...new Uint8Array(calls[1].init?.body as ArrayBuffer)]).toEqual([9, 8, 7]);
    // 传入的字节数组被拷贝，后续修改不影响请求体
    expect(body).toEqual(new Uint8Array([9, 8, 7]));

    const missing = new WebDavAdapter(config, mockFetch(() => new Response('', { status: 404 })).impl);
    expect(await missing.getBytes('none')).toBeNull();
    const failing = new WebDavAdapter(config, mockFetch(() => new Response('', { status: 500 })).impl);
    await expect(failing.putBytes('x', new Uint8Array([1]))).rejects.toMatchObject({ code: 'HTTP_ERROR' });
  });

  it('delete：2xx 与 404 视为成功，其他状态报错', async () => {
    const ok = new WebDavAdapter(config, mockFetch(() => new Response(null, { status: 204 })).impl);
    await expect(ok.delete('a')).resolves.toBeUndefined();
    const notFound = new WebDavAdapter(config, mockFetch(() => new Response('', { status: 404 })).impl);
    await expect(notFound.delete('a')).resolves.toBeUndefined();
    const failing = new WebDavAdapter(config, mockFetch(() => new Response('', { status: 500 })).impl);
    await expect(failing.delete('a')).rejects.toMatchObject({ code: 'HTTP_ERROR', details: { status: 500 } });
  });

  it('ensureCollection 逐级 MKCOL，405/301/302/409 视为已存在', async () => {
    const statuses = [201, 405, 409];
    let i = 0;
    const { calls, impl } = mockFetch(() => new Response('', { status: statuses[i++] ?? 200 }));
    const adapter = new WebDavAdapter(config, impl);
    await adapter.ensureCollection('askproject/attachments');
    expect(calls.map((c) => `${c.init?.method} ${c.url}`)).toEqual([
      'MKCOL https://dav.example.com/dav/askproject',
      'MKCOL https://dav.example.com/dav/askproject/attachments',
    ]);
    for (const status of [301, 302]) {
      const a = new WebDavAdapter(config, mockFetch(() => new Response('', { status })).impl);
      await expect(a.ensureCollection('askproject')).resolves.toBeUndefined();
    }
    const failing = new WebDavAdapter(config, mockFetch(() => new Response('', { status: 403 })).impl);
    await expect(failing.ensureCollection('askproject')).rejects.toMatchObject({ code: 'HTTP_ERROR', details: { status: 403 } });
  });

  it('ping 默认确保 askproject 目录存在', async () => {
    const { calls, impl } = mockFetch(() => new Response('', { status: 201 }));
    const adapter = new WebDavAdapter(config, impl);
    await adapter.ping();
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('https://dav.example.com/dav/askproject');
  });

  it('网络异常转换为 NETWORK_ERROR', async () => {
    const impl = (async () => {
      throw new TypeError('Failed to fetch');
    }) as typeof fetch;
    const adapter = new WebDavAdapter(config, impl);
    await expect(adapter.getText('a')).rejects.toMatchObject({ code: 'NETWORK_ERROR' });
    const impl2 = (async () => {
      throw 'boom';
    }) as unknown as typeof fetch;
    const adapter2 = new WebDavAdapter(config, impl2);
    await expect(adapter2.getText('a')).rejects.toMatchObject({ code: 'NETWORK_ERROR' });
  });
});