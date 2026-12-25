// Original minimalist pulse waveform icon for Brain Pulse (MIT, TaiOne).
import { deflateSync, crc32 } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';

function u32(n) {
  const b = Buffer.alloc(4);
  b.writeUInt32BE(n);
  return b;
}

function chunk(type, data) {
  const input = Buffer.concat([Buffer.from(type), data]);
  return Buffer.concat([u32(data.length), input, u32(crc32(input))]);
}

function distToSegment(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

function mix(a, b, t) {
  return Math.round(a + (b - a) * clamp(t, 0, 1));
}

// Cedar green background (#33594a), warm washi stroke (#f4f2ec), subtle sage ring (#4a7564)
const BG = [0x33, 0x59, 0x4a];
const RING = [0x4c, 0x76, 0x65];
const INK = [0xf4, 0xf2, 0xec];
const DOT = [0xd8, 0xc3, 0x9e];

const segments = [
  [0.18, 0.54, 0.31, 0.54],
  [0.31, 0.54, 0.38, 0.39],
  [0.38, 0.39, 0.46, 0.69],
  [0.46, 0.69, 0.56, 0.25],
  [0.56, 0.25, 0.64, 0.61],
  [0.64, 0.61, 0.70, 0.54],
  [0.70, 0.54, 0.82, 0.54]
];

mkdirSync('icons', { recursive: true });
for (const size of [180, 192, 512]) {
  const rowStride = size * 3 + 1;
  const raw = Buffer.alloc(rowStride * size);
  const stroke = 0.036;
  const ringR = 0.385;
  const ringW = 0.011;
  const dotX = 0.56;
  const dotY = 0.25;
  const dotR = 0.042;
  const aa = 1.25 / size;

  for (let y = 0; y < size; y++) {
    raw[y * rowStride] = 0;
    const ny = (y + 0.5) / size;
    for (let x = 0; x < size; x++) {
      const nx = (x + 0.5) / size;
      let r = BG[0], g = BG[1], b = BG[2];

      const cd = Math.abs(Math.hypot(nx - 0.5, ny - 0.5) - ringR);
      const ringAlpha = clamp((ringW - cd) / aa + 0.5, 0, 1) * 0.65;
      r = mix(r, RING[0], ringAlpha);
      g = mix(g, RING[1], ringAlpha);
      b = mix(b, RING[2], ringAlpha);

      let minD = Infinity;
      for (const [x1, y1, x2, y2] of segments) {
        const d = distToSegment(nx, ny, x1, y1, x2, y2);
        if (d < minD) minD = d;
      }
      const lineAlpha = clamp((stroke - minD) / aa + 0.5, 0, 1);
      r = mix(r, INK[0], lineAlpha);
      g = mix(g, INK[1], lineAlpha);
      b = mix(b, INK[2], lineAlpha);

      const dd = Math.hypot(nx - dotX, ny - dotY);
      const dotAlpha = clamp((dotR - dd) / aa + 0.5, 0, 1);
      r = mix(r, DOT[0], dotAlpha);
      g = mix(g, DOT[1], dotAlpha);
      b = mix(b, DOT[2], dotAlpha);

      const idx = y * rowStride + 1 + x * 3;
      raw[idx] = r;
      raw[idx + 1] = g;
      raw[idx + 2] = b;
    }
  }

  const png = Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', Buffer.concat([u32(size), u32(size), Buffer.from([8, 2, 0, 0, 0])])),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0))
  ]);
  writeFileSync('icons/app-' + size + '.png', png);
}
console.log('Generated icons/app-180.png, app-192.png, app-512.png');
