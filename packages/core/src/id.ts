/** 生成带前缀的短唯一标识。优先使用 WebCrypto 的 randomUUID。 */
export function createId(prefix: string): string {
  const cryptoObj = globalThis.crypto;
  let random: string;
  if (cryptoObj && typeof cryptoObj.randomUUID === 'function') {
    random = cryptoObj.randomUUID().replace(/-/g, '').slice(0, 12);
  } else {
    random = Math.random().toString(36).slice(2, 14).padEnd(12, '0');
  }
  return `${prefix}_${Date.now().toString(36)}${random}`;
}