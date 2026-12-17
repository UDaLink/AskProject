import { base64ToBytes, bytesToBase64, decryptBytes, encryptBytes, utf8Decode, utf8Encode } from '../storage/crypto';
import { SCHEMA_VERSION, type AppData } from '../types';
import { SyncError } from './errors';
import { SYNC_FORMAT, SYNC_VERSION, type RemoteEnvelope } from './types';

export interface EncodeEnvelopeOptions {
  data: AppData;
  revision: number;
  deviceId: string;
  key: CryptoKey | null;
  salt: string | null;
  now?: string;
}

export async function encodeEnvelope(opts: EncodeEnvelopeOptions): Promise<RemoteEnvelope> {
  const json = JSON.stringify(opts.data);
  const base = {
    format: SYNC_FORMAT as typeof SYNC_FORMAT,
    version: SYNC_VERSION,
    revision: opts.revision,
    deviceId: opts.deviceId,
    updatedAt: opts.now ?? new Date().toISOString(),
  };
  if (opts.key) {
    if (!opts.salt) throw new SyncError('MISSING_SALT', '缺少加密盐值');
    const cipher = await encryptBytes(opts.key, utf8Encode(json));
    return { ...base, encrypted: true, salt: opts.salt, payload: bytesToBase64(cipher) };
  }
  return { ...base, encrypted: false, payload: bytesToBase64(utf8Encode(json)) };
}

export function assertEnvelope(value: unknown): asserts value is RemoteEnvelope {
  if (!value || typeof value !== 'object') throw new SyncError('INVALID_ENVELOPE', '远端数据不是有效的同步文件');
  const env = value as Partial<RemoteEnvelope>;
  if (env.format !== SYNC_FORMAT) throw new SyncError('INVALID_ENVELOPE', '远端文件格式不匹配');
  if (typeof env.version !== 'number' || env.version > SYNC_VERSION) {
    throw new SyncError('INVALID_ENVELOPE', '远端文件版本过高，请升级应用');
  }
  if (typeof env.revision !== 'number' || typeof env.payload !== 'string' || typeof env.encrypted !== 'boolean') {
    throw new SyncError('INVALID_ENVELOPE', '远端同步文件缺少必要字段');
  }
}

function normalizeData(raw: unknown): AppData {
  const data = (raw ?? {}) as Partial<AppData>;
  return {
    schemaVersion: typeof data.schemaVersion === 'number' ? data.schemaVersion : SCHEMA_VERSION,
    people: Array.isArray(data.people) ? data.people : [],
    projects: Array.isArray(data.projects) ? data.projects : [],
    customFields: Array.isArray(data.customFields) ? data.customFields : [],
    attachments: Array.isArray(data.attachments) ? data.attachments : [],
    updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : new Date().toISOString(),
  };
}

export async function decodeEnvelope(env: RemoteEnvelope, key: CryptoKey | null): Promise<AppData> {
  assertEnvelope(env);
  let bytes: Uint8Array;
  try {
    bytes = base64ToBytes(env.payload);
  } catch {
    throw new SyncError('INVALID_ENVELOPE', '远端数据载荷损坏');
  }
  if (env.encrypted) {
    if (!key) throw new SyncError('NEED_PASSPHRASE', '需要输入加密口令解锁数据', { salt: env.salt ?? null });
    try {
      bytes = await decryptBytes(key, bytes);
    } catch {
      throw new SyncError('DECRYPT_FAILED', '解密失败：口令错误或数据已损坏');
    }
  }
  try {
    return normalizeData(JSON.parse(utf8Decode(bytes)));
  } catch {
    throw new SyncError('INVALID_ENVELOPE', '远端数据内容无法解析');
  }
}