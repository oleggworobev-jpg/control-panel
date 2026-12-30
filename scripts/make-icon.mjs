// Генерирует control-panel.ico (256×256 PNG внутри ICO) без внешних зависимостей.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SIZE = 256;
const SS = 2; // суперсэмплинг
const N = SIZE * SS;

function hex(h) {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function sdRoundRect(px, py, x, y, w, h, r) {
  const cx = x + w / 2;
  const cy = y + h / 2;
  const hw = w / 2;
  const hh = h / 2;
  const dx = Math.abs(px - cx) - hw + r;
  const dy = Math.abs(py - cy) - hh + r;
  return Math.min(Math.max(dx, dy), 0) + Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) - r;
}

const aa = 0.8 / N;

// Слои: [x, y, w, h, radius, color]
const layers = [
  [0.035, 0.035, 0.93, 0.93, 0.2, '#131518'],
  [0.035, 0.035, 0.93, 0.93, 0.2, null, 0.022, '#2a2e34'], // обводка
  [0.16, 0.2, 0.68, 0.6, 0.11, '#17191c'],
  [0.16, 0.2, 0.68, 0.6, 0.11, null, 0.016, '#343941'],
  [0.24, 0.295, 0.2, 0.14, 0.035, '#a62b3e'],
  [0.48, 0.295, 0.24, 0.14, 0.035, '#3f454e'],
  [0.24, 0.535, 0.48, 0.045, 0.022, '#63b97f'],
  [0.24, 0.635, 0.34, 0.045, 0.022, '#565c66'],
];

// Композитинг в линейном буфере N×N
const buf = new Float32Array(N * N * 4); // r,g,b,a (0..1), альфа-премультипликация не нужна — рисуем over

for (let py = 0; py < N; py++) {
  for (let px = 0; px < N; px++) {
    const u = (px + 0.5) / N;
    const v = (py + 0.5) / N;
    let r = 0, g = 0, b = 0, a = 0;
    for (const [x, y, w, h, rad, fill, strokeW, strokeCol] of layers) {
      const sd = sdRoundRect(u, v, x, y, w, h, rad);
      let cov;
      if (strokeCol) {
        // кольцо: внутри внешней границы и снаружи внутренней
        const outer = smooth(sd, aa);
        const inner = smooth(sd + strokeW, aa);
        cov = outer - inner;
        if (cov <= 0) continue;
        const [cr, cg, cb] = hex(strokeCol);
        const na = cov + a * (1 - cov);
        r = (cr / 255) * cov + r * (1 - cov);
        g = (cg / 255) * cov + g * (1 - cov);
        b = (cb / 255) * cov + b * (1 - cov);
        a = na;
      } else {
        cov = smooth(sd, aa);
        if (cov <= 0) continue;
        const [cr, cg, cb] = hex(fill);
        const na = cov + a * (1 - cov);
        r = (cr / 255) * cov + r * (1 - cov);
        g = (cg / 255) * cov + g * (1 - cov);
        b = (cb / 255) * cov + b * (1 - cov);
        a = na;
      }
    }
    const i = (py * N + px) * 4;
    buf[i] = r;
    buf[i + 1] = g;
    buf[i + 2] = b;
    buf[i + 3] = a;
  }
}

function smooth(sd, width) {
  // sd < -width → 1 (внутри), sd > width → 0
  const t = Math.max(0, Math.min(1, 0.5 - sd / (2 * width)));
  return t * t * (3 - 2 * t);
}

// Даунсэмплинг SS×SS → SIZE×SIZE и упаковка в RGBA (straight alpha)
const rgba = Buffer.alloc(SIZE * SIZE * 4);
for (let y = 0; y < SIZE; y++) {
  for (let x = 0; x < SIZE; x++) {
    let r = 0, g = 0, b = 0, a = 0;
    for (let sy = 0; sy < SS; sy++) {
      for (let sx = 0; sx < SS; sx++) {
        const i = ((y * SS + sy) * N + (x * SS + sx)) * 4;
        r += buf[i];
        g += buf[i + 1];
        b += buf[i + 2];
        a += buf[i + 3];
      }
    }
    const n = SS * SS;
    r /= n; g /= n; b /= n; a /= n;
    const o = (y * SIZE + x) * 4;
    if (a > 0.0001) {
      rgba[o] = Math.round(Math.min(1, r / a) * 255);
      rgba[o + 1] = Math.round(Math.min(1, g / a) * 255);
      rgba[o + 2] = Math.round(Math.min(1, b / a) * 255);
      rgba[o + 3] = Math.round(Math.min(1, a) * 255);
    }
  }
}

// PNG-энкодер
function crc32(buf) {
  let c;
  const table = crc32.table || (crc32.table = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      t[n] = c >>> 0;
    }
    return t;
  })());
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) crc = table[(crc ^ buf[i]) & 255] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])));
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

const raw = Buffer.alloc(SIZE * (SIZE * 4 + 1));
for (let y = 0; y < SIZE; y++) {
  raw[y * (SIZE * 4 + 1)] = 0;
  rgba.copy(raw, y * (SIZE * 4 + 1) + 1, y * SIZE * 4, (y + 1) * SIZE * 4);
}
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(SIZE, 0);
ihdr.writeUInt32BE(SIZE, 4);
ihdr[8] = 8; // bit depth
ihdr[9] = 6; // RGBA
const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk('IHDR', ihdr),
  chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
  chunk('IEND', Buffer.alloc(0)),
]);

// ICO
const header = Buffer.alloc(6);
header.writeUInt16LE(0, 0);
header.writeUInt16LE(1, 2);
header.writeUInt16LE(1, 4);
const entry = Buffer.alloc(16);
entry[0] = 0; // 256
entry[1] = 0;
entry[2] = 0;
entry[3] = 0;
entry.writeUInt16LE(1, 4);
entry.writeUInt16LE(32, 6);
entry.writeUInt32LE(png.length, 8);
entry.writeUInt32LE(22, 12);
const ico = Buffer.concat([header, entry, png]);
fs.writeFileSync(path.join(root, 'control-panel.ico'), ico);
fs.writeFileSync(path.join(root, 'web', 'public', 'icon-256.png'), png);
console.log('control-panel.ico создан,', ico.length, 'байт');
