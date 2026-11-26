// Renders the small white glyphs used by the Windows taskbar thumbnail buttons
// (electron/thumb-*.png). No dependencies: rasterize simple shapes, write PNG.
import { deflateSync } from 'node:zlib';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const S = 32; // rendered at 2x for crispness; Windows scales to 16px
const clamp = (v) => Math.max(0, Math.min(1, v));

// Signed distance functions (negative = inside) in a 0..32 coordinate space.
const shapes = {
  pause: (x, y) => {
    const bar = (cx) => Math.max(Math.abs(x - cx) - 3, Math.abs(y - 16) - 9);
    return Math.min(bar(11), bar(21));
  },
  stop: (x, y) => Math.max(Math.abs(x - 16) - 8, Math.abs(y - 16) - 8),
};

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let i = 0; i < 8; i++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type, data) => {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const c = Buffer.alloc(4);
  c.writeUInt32BE(crc(td));
  return Buffer.concat([len, td, c]);
};

function png(sdf) {
  const raw = Buffer.alloc((S * 4 + 1) * S);
  for (let j = 0; j < S; j++) {
    for (let i = 0; i < S; i++) {
      const a = clamp(0.5 - sdf(i + 0.5, j + 0.5));
      const o = j * (S * 4 + 1) + 1 + i * 4;
      raw[o] = raw[o + 1] = raw[o + 2] = 255;
      raw[o + 3] = Math.round(255 * a);
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(S, 0);
  ihdr.writeUInt32BE(S, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

// Simple, robust triangle SDF approximation for play/skip.
function triangle(ax, ay, bx, by, cx, cy) {
  const edge = (x1, y1, x2, y2) => (x, y) => ((x2 - x1) * (y - y1) - (y2 - y1) * (x - x1)) / Math.hypot(x2 - x1, y2 - y1);
  const e = [edge(ax, ay, bx, by), edge(bx, by, cx, cy), edge(cx, cy, ax, ay)];
  return (x, y) => Math.max(...e.map((f) => -f(x, y)));
}
shapes.play = triangle(10, 7, 25, 16, 10, 25);
const skipTri = triangle(7, 8, 20, 16, 7, 24);
shapes.skip = (x, y) => Math.min(skipTri(x, y), Math.max(Math.abs(x - 23) - 2, Math.abs(y - 16) - 8));

for (const [name, sdf] of Object.entries(shapes)) {
  const out = fileURLToPath(new URL(`../electron/thumb-${name}.png`, import.meta.url));
  writeFileSync(out, png(sdf));
  console.log('wrote', out);
}
