// 生成 PWA 图标（纯 Node，无外部依赖）
// 用法：node scripts/generate-icons.mjs
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const outDir = resolve(__dirname, '../apps/web/public/icons');
mkdirSync(outDir, { recursive: true });

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([len, body, crc]);
}

function encodePng(width, height, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0;
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const mix = (a, b, t) => a + (b - a) * t;

// 圆角矩形有向距离（内部为负）
function sdRoundRect(px, py, cx, cy, hw, hh, r) {
  const dx = Math.abs(px - cx) - (hw - r);
  const dy = Math.abs(py - cy) - (hh - r);
  const ox = Math.max(dx, 0);
  const oy = Math.max(dy, 0);
  return Math.hypot(ox, oy) + Math.min(Math.max(dx, dy), 0) - r;
}

// 连续圆角（squircle / 超椭圆）近似有向距离（内部为负）
function sdSquircle(px, py, cx, cy, half, n = 4.5) {
  const u = Math.abs(px - cx) / half;
  const v = Math.abs(py - cy) / half;
  const lp = Math.pow(Math.pow(u, n) + Math.pow(v, n), 1 / n);
  return (lp - 1) * half * 0.7;
}

// 星形（超椭圆）近似有向值
function sdStar(px, py, cx, cy, r) {
  const u = Math.abs(px - cx) / r;
  const v = Math.abs(py - cy) / r;
  const p = 0.56;
  return (Math.pow(u, p) + Math.pow(v, p) - 1) * r * 0.5;
}

const colorAt = (t) => {
  // 系统蓝：#1a8cff -> #0071e3（仅蓝色过渡，无蓝紫渐变）
  const r = mix(26, 0, t);
  const g = mix(140, 113, t);
  const b = mix(255, 227, t);
  return [r, g, b];
};

function sample(x, y, size, maskable) {
  const cx = size / 2;
  const cy = size / 2;
  // 背景渐变
  const t = clamp(y / size);
  let [r, g, b] = colorAt(t);
  let a = 1;

  if (!maskable) {
    const dSq = sdSquircle(x, y, cx, cy, size * 0.48, 4.5);
    a = clamp(0.5 - dSq);
  }

  // 图形缩放（maskable 安全区留白）
  const s = maskable ? 0.78 : 1;
  const gx = (x - cx) / s + cx;
  const gy = (y - cy) / s + cy;

  // 对话气泡主体 + 圆尾
  const bcy = cy - size * 0.025;
  const dBubble = sdRoundRect(gx, gy, cx, bcy, size * 0.265, size * 0.195, size * 0.085);
  const dTail = Math.hypot(gx - (cx - size * 0.135), gy - (bcy + size * 0.185)) - size * 0.062;
  const dWhale = Math.min(dBubble, dTail);
  const wGlyph = clamp(0.5 - dWhale);
  if (wGlyph > 0) {
    r = mix(r, 255, wGlyph);
    g = mix(g, 255, wGlyph);
    b = mix(b, 255, wGlyph);
  }

  // 气泡内的星芒
  const dStar = sdStar(gx, gy, cx, bcy + size * 0.005, size * 0.2);
  const wStar = clamp(0.5 - dStar);
  if (wStar > 0) {
    const [sr, sg, sb] = [0, 106, 214];
    r = mix(r, sr, wStar);
    g = mix(g, sg, wStar);
    b = mix(b, sb, wStar);
  }

  return [r, g, b, a * 255];
}

function render(size, maskable) {
  const buf = Buffer.alloc(size * size * 4);
  const SS = 3; // 3x3 超采样抗锯齿
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const [sr, sg, sb, sa] = sample(x + (sx + 0.5) / SS, y + (sy + 0.5) / SS, size, maskable);
          const w = sa / 255;
          r += sr * w;
          g += sg * w;
          b += sb * w;
          a += sa;
        }
      }
      const n = SS * SS;
      const alpha = a / n;
      const i = (y * size + x) * 4;
      const aw = alpha / 255;
      buf[i] = aw > 0 ? Math.round(r / n / aw) : 0;
      buf[i + 1] = aw > 0 ? Math.round(g / n / aw) : 0;
      buf[i + 2] = aw > 0 ? Math.round(b / n / aw) : 0;
      buf[i + 3] = Math.round(alpha);
    }
  }
  return encodePng(size, size, buf);
}

const targets = [
  { file: 'icon-192.png', size: 192, maskable: false },
  { file: 'icon-512.png', size: 512, maskable: false },
  { file: 'icon-512-maskable.png', size: 512, maskable: true },
];

for (const t of targets) {
  const png = render(t.size, t.maskable);
  writeFileSync(resolve(outDir, t.file), png);
  console.log(`generated ${t.file} (${png.length} bytes)`);
}