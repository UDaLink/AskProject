/**
 * 端到端加密工具：WebCrypto 实现，浏览器与 Node 20+ 通用。
 * 密文格式：[ 'A' 'S' 'K' '1' ][ 12 字节 IV ][ AES-GCM 密文（含 16 字节 tag）]
 */

const MAGIC = new Uint8Array([0x41, 0x53, 0x4b, 0x31]); // "ASK1"
const IV_LENGTH = 12;
const SALT_LENGTH = 16;
export const PBKDF2_ITERATIONS = 250_000;
export const VERIFIER_TEXT = 'askproject::vault-verifier::v1';

export class VaultError extends Error {
  code: 'INVALID_PASSPHRASE' | 'DECRYPT_FAILED' | 'BAD_PAYLOAD';
  constructor(code: VaultError['code'], message?: string) {
    super(message ?? code);
    this.name = 'VaultError';
    this.code = code;
  }
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export function utf8Encode(text: string): Uint8Array {
  return encoder.encode(text);
}

export function utf8Decode(bytes: Uint8Array): string {
  return decoder.decode(bytes);
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    const slice = bytes.subarray(i, i + chunk);
    binary += String.fromCharCode.apply(null, slice as unknown as number[]);
  }
  return btoa(binary);
}

export function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

function getSubtle(): SubtleCrypto {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) throw new Error('WebCrypto 不可用：需要 HTTPS 或 localhost 环境');
  return subtle;
}

export function randomBytes(length: number): Uint8Array {
  const out = new Uint8Array(length);
  globalThis.crypto.getRandomValues(out);
  return out;
}

export async function deriveVaultKey(
  passphrase: string,
  salt: Uint8Array,
  iterations: number = PBKDF2_ITERATIONS,
): Promise<CryptoKey> {
  const subtle = getSubtle();
  const baseKey = await subtle.importKey('raw', utf8Encode(passphrase) as unknown as BufferSource, 'PBKDF2', false, [
    'deriveKey',
  ]);
  return subtle.deriveKey(
    { name: 'PBKDF2', salt: salt as unknown as BufferSource, iterations, hash: 'SHA-256' },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export async function encryptBytes(key: CryptoKey, plain: Uint8Array): Promise<Uint8Array> {
  const subtle = getSubtle();
  const iv = randomBytes(IV_LENGTH);
  const cipher = new Uint8Array(
    await subtle.encrypt({ name: 'AES-GCM', iv: iv as unknown as BufferSource }, key, plain as unknown as BufferSource),
  );
  const out = new Uint8Array(MAGIC.length + IV_LENGTH + cipher.length);
  out.set(MAGIC, 0);
  out.set(iv, MAGIC.length);
  out.set(cipher, MAGIC.length + IV_LENGTH);
  return out;
}

export async function decryptBytes(key: CryptoKey, payload: Uint8Array): Promise<Uint8Array> {
  if (payload.length <= MAGIC.length + IV_LENGTH) throw new VaultError('BAD_PAYLOAD', '密文格式无效');
  for (let i = 0; i < MAGIC.length; i++) {
    if (payload[i] !== MAGIC[i]) throw new VaultError('BAD_PAYLOAD', '密文头无效');
  }
  const iv = payload.subarray(MAGIC.length, MAGIC.length + IV_LENGTH);
  const cipher = payload.subarray(MAGIC.length + IV_LENGTH);
  const subtle = getSubtle();
  try {
    const plain = await subtle.decrypt(
      { name: 'AES-GCM', iv: iv as unknown as BufferSource },
      key,
      cipher as unknown as BufferSource,
    );
    return new Uint8Array(plain);
  } catch {
    throw new VaultError('DECRYPT_FAILED', '解密失败：口令错误或数据已损坏');
  }
}

export async function encryptText(key: CryptoKey, text: string): Promise<string> {
  return bytesToBase64(await encryptBytes(key, utf8Encode(text)));
}

export async function decryptText(key: CryptoKey, b64: string): Promise<string> {
  return utf8Decode(await decryptBytes(key, base64ToBytes(b64)));
}

export interface VaultMaterial {
  key: CryptoKey;
  salt: string;
  verifier: string;
}

/** 首次开启加密：生成盐、派生密钥、生成口令校验串。 */
export async function createVault(passphrase: string): Promise<VaultMaterial> {
  if (!passphrase || passphrase.length < 4) throw new VaultError('INVALID_PASSPHRASE', '口令至少 4 个字符');
  const saltBytes = randomBytes(SALT_LENGTH);
  const key = await deriveVaultKey(passphrase, saltBytes);
  const verifier = await encryptText(key, VERIFIER_TEXT);
  return { key, salt: bytesToBase64(saltBytes), verifier };
}

/** 校验口令并派生密钥；口令错误抛出 VaultError('INVALID_PASSPHRASE')。 */
export async function unlockVault(passphrase: string, salt: string, verifier: string): Promise<CryptoKey> {
  const key = await deriveVaultKey(passphrase, base64ToBytes(salt));
  try {
    const text = await decryptText(key, verifier);
    if (text !== VERIFIER_TEXT) throw new Error('mismatch');
  } catch {
    throw new VaultError('INVALID_PASSPHRASE', '口令错误');
  }
  return key;
}

/** 已持有密钥时生成校验串（新设备从远端拿到盐后使用）。 */
export async function makeVerifier(key: CryptoKey): Promise<string> {
  return encryptText(key, VERIFIER_TEXT);
}