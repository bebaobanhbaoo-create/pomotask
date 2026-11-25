// Renders the app icon (same design as public/icon.svg) to electron/icon.png
// without external dependencies: rasterize with simple signed-distance shapes.
import { deflateSync } from 'node:zlib';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const S = 256;
const k = S / 128;
const px = Buffer.alloc(S * S * 4);
const clamp = (v) => Math.max(0, Math.min(1, v));
const roundRect = (x, y, w, h, r) => {
  const dx = Math.max(Math.abs(x - w / 2) - (w / 2 - r), 0);
  const dy = Math.max(Math.abs(y - h / 2) - (h / 2 - r), 0);
  return Math.hypot(dx, dy) - r;
};
const segDist = (x, y, ax, ay, bx, by) => {
  const t = clamp(((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2));
  return Math.hypot(x - (ax + t * (bx - ax)), y - (ay + t * (by - ay)));
};

for (let j = 0; j < S; j++) {
  for (let i = 0; i < S; i++) {
    const x = (i + 0.5) / k;
    const y = (j + 0.5) / k;
    const bg = clamp(0.5 - roundRect(x, y, 128, 128, 28) * k);
    const ring = Math.abs(Math.hypot(x - 64, y - 70) - 38) - 4.5;
    const hand = Math.min(segDist(x, y, 64, 44, 64, 72), segDist(x, y, 64, 72, 80, 82)) - 4.5;
    const top = segDist(x, y, 50, 20, 78, 20) - 4.5;
    const white = clamp(0.5 - Math.min(ring, hand, top) * k);
    const o = (j * S + i) * 4;
    px[o] = Math.round(240 * (1 - white) + 255 * white);
    px[o + 1] = Math.round(91 * (1 - white) + 255 * white);
    px[o + 2] = Math.round(75 * (1 - white) + 255 * white);
    px[o + 3] = Math.round(255 * bg);
  }
}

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
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(S, 0);
ihdr.writeUInt32BE(S, 4);
ihdr[8] = 8;
ihdr[9] = 6;
const raw = Buffer.alloc((S * 4 + 1) * S);
for (let j = 0; j < S; j++) px.copy(raw, j * (S * 4 + 1) + 1, j * S * 4, (j + 1) * S * 4);
const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
const out = fileURLToPath(new URL('../electron/icon.png', import.meta.url));
writeFileSync(out, png);
console.log('wrote', out);
