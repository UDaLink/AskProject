import { describe, expect, it } from 'vitest';
import {
  base64ToBytes,
  bytesToBase64,
  createVault,
  decryptBytes,
  decryptText,
  deriveVaultKey,
  encryptBytes,
  encryptText,
  makeVerifier,
  PBKDF2_ITERATIONS,
  randomBytes,
  unlockVault,
  utf8Decode,
  utf8Encode,
  VaultError,
  VERIFIER_TEXT,
} from '../src';

describe('字节与编解码工具', () => {
  it('utf8 往返支持中文与 emoji', () => {
    const text = '问项 AskProject 🚀';
    expect(utf8Decode(utf8Encode(text))).toBe(text);
  });

  it('base64 往返，包括空数组与二进制', () => {
    expect(bytesToBase64(new Uint8Array(0))).toBe('');
    expect(base64ToBytes('').length).toBe(0);
    const bytes = new Uint8Array(1000).map((_, i) => i % 256);
    expect([...base64ToBytes(bytesToBase64(bytes))]).toEqual([...bytes]);
  });

  it('base64 分块编码处理超过 32KB 的数据', () => {
    const bytes = randomBytes(40_000);
    const decoded = base64ToBytes(bytesToBase64(bytes));
    expect(decoded.length).toBe(bytes.length);
    expect(decoded[39_999]).toBe(bytes[39_999]);
  });

  it('randomBytes 返回指定长度且不重复', () => {
    const a = randomBytes(16);
    const b = randomBytes(16);
    expect(a.length).toBe(16);
    expect([...a]).not.toEqual([...b]);
  });
});

describe('密钥派生与信封加密', () => {
  it('PBKDF2 迭代次数常量为 250000', () => {
    expect(PBKDF2_ITERATIONS).toBe(250_000);
  });

  it('相同口令与盐派生的密钥可互相解密', async () => {
    const salt = randomBytes(16);
    const k1 = await deriveVaultKey('passphrase', salt, 1000);
    const k2 = await deriveVaultKey('passphrase', salt, 1000);
    const cipher = await encryptText(k1, '你好，问项');
    expect(await decryptText(k2, cipher)).toBe('你好，问项');
  });

  it('加密文本每次使用随机 IV，密文不同', async () => {
    const salt = randomBytes(16);
    const key = await deriveVaultKey('pw', salt, 1000);
    const c1 = await encryptText(key, 'same');
    const c2 = await encryptText(key, 'same');
    expect(c1).not.toBe(c2);
    expect(await decryptText(key, c1)).toBe('same');
    expect(await decryptText(key, c2)).toBe('same');
  });

  it('密文以 ASK1 魔数开头，字节长度正确', async () => {
    const key = await deriveVaultKey('pw', randomBytes(16), 1000);
    const plain = utf8Encode('hello');
    const cipher = await encryptBytes(key, plain);
    expect(String.fromCharCode(...cipher.slice(0, 4))).toBe('ASK1');
    expect(cipher.length).toBe(4 + 12 + plain.length + 16);
    expect([...(await decryptBytes(key, cipher))]).toEqual([...plain]);
  });

  it('错误密钥解密抛出 DECRYPT_FAILED', async () => {
    const k1 = await deriveVaultKey('pw1', randomBytes(16), 1000);
    const k2 = await deriveVaultKey('pw2', randomBytes(16), 1000);
    const cipher = await encryptBytes(k1, utf8Encode('secret'));
    await expect(decryptBytes(k2, cipher)).rejects.toMatchObject({ name: 'VaultError', code: 'DECRYPT_FAILED' });
  });

  it('过短或魔数错误的密文抛出 BAD_PAYLOAD', async () => {
    const key = await deriveVaultKey('pw', randomBytes(16), 1000);
    await expect(decryptBytes(key, new Uint8Array(10))).rejects.toMatchObject({ code: 'BAD_PAYLOAD' });
    const bad = new Uint8Array(4 + 12 + 20).fill(1);
    await expect(decryptBytes(key, bad)).rejects.toMatchObject({ code: 'BAD_PAYLOAD' });
  });

  it('密文被篡改时认证失败', async () => {
    const key = await deriveVaultKey('pw', randomBytes(16), 1000);
    const cipher = await encryptBytes(key, utf8Encode('secret'));
    cipher[cipher.length - 1] ^= 0xff;
    await expect(decryptBytes(key, cipher)).rejects.toMatchObject({ code: 'DECRYPT_FAILED' });
  });
});

describe('保险库（口令校验）', () => {
  it('口令过短时拒绝创建', async () => {
    await expect(createVault('')).rejects.toBeInstanceOf(VaultError);
    await expect(createVault('123')).rejects.toMatchObject({ code: 'INVALID_PASSPHRASE' });
  });

  it('创建保险库后可用正确口令解锁', async () => {
    const vault = await createVault('my-pass');
    expect(vault.salt.length).toBeGreaterThan(10);
    expect(await decryptText(vault.key, vault.verifier)).toBe(VERIFIER_TEXT);
    const unlocked = await unlockVault('my-pass', vault.salt, vault.verifier);
    expect(await decryptText(unlocked, vault.verifier)).toBe(VERIFIER_TEXT);
  });

  it('错误口令解锁抛出 INVALID_PASSPHRASE', async () => {
    const vault = await createVault('correct-pass');
    await expect(unlockVault('wrong-pass', vault.salt, vault.verifier)).rejects.toMatchObject({
      name: 'VaultError',
      code: 'INVALID_PASSPHRASE',
    });
  });

  it('makeVerifier 生成的校验串可被 unlockVault 接受', async () => {
    const salt = randomBytes(16);
    const saltB64 = bytesToBase64(salt);
    const key = await deriveVaultKey('another-pass', salt, 1000).catch(() => null);
    // 用低迭代派生不方便配合 unlockVault（默认迭代），这里直接用 createVault 的盐与密钥
    void key;
    void saltB64;
    const vault = await createVault('pass-1234');
    const verifier2 = await makeVerifier(vault.key);
    const unlocked = await unlockVault('pass-1234', vault.salt, verifier2);
    expect(await decryptText(unlocked, verifier2)).toBe(VERIFIER_TEXT);
  });

  it('校验串内容不正确时视为口令错误', async () => {
    const vault = await createVault('pass-1234');
    const bogus = await encryptText(vault.key, 'not the verifier');
    await expect(unlockVault('pass-1234', vault.salt, bogus)).rejects.toMatchObject({ code: 'INVALID_PASSPHRASE' });
  });
});