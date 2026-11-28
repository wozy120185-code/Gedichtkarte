// Erzeugt die App-Icons (192, 512 und 180 für Apple) ohne externe Pakete.
// Motiv: Sonnengelber Hintergrund, cremefarbenes Buch mit Zeilen. Aufruf: node scripts/make-icons.mjs
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'public');

const SUN = [255, 200, 61];
const CREAM = [255, 248, 236];
const INK = [31, 42, 68];
const CORAL = [255, 122, 138];

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}

// Rundes Rechteck: liegt (x,y) innerhalb?
function inRoundRect(x, y, x0, y0, x1, y1, r) {
  if (x < x0 || x > x1 || y < y0 || y > y1) return false;
  const cx = Math.min(Math.max(x, x0 + r), x1 - r);
  const cy = Math.min(Math.max(y, y0 + r), y1 - r);
  return (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
}

function drawPixel(u, v) {
  // u, v in 0..1
  // Hintergrund: Sonne, außen leicht Koralle
  let color = SUN;
  const dist = Math.hypot(u - 0.5, v - 0.5);
  if (dist > 0.62) color = CORAL;

  // Buch: cremefarbene Fläche mit Mittelspalt
  const bookX0 = 0.2, bookX1 = 0.8, bookY0 = 0.28, bookY1 = 0.72;
  if (inRoundRect(u, v, bookX0, bookY0, bookX1, bookY1, 0.06)) {
    color = CREAM;
    // Zeilen (dunkle Striche)
    const lines = [0.4, 0.5, 0.6];
    for (const ly of lines) {
      if (u > 0.3 && u < 0.7 && Math.abs(v - ly) < 0.013) color = INK;
    }
    // Buchrücken
    if (Math.abs(u - 0.5) < 0.012) color = CORAL;
  }
  return color;
}

function makePng(size) {
  const raw = Buffer.alloc((size * 3 + 1) * size);
  let p = 0;
  for (let y = 0; y < size; y++) {
    raw[p++] = 0; // Filter: keiner
    for (let x = 0; x < size; x++) {
      const [r, g, b] = drawPixel((x + 0.5) / size, (y + 0.5) / size);
      raw[p++] = r;
      raw[p++] = g;
      raw[p++] = b;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // Bittiefe
  ihdr[9] = 2; // RGB
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0))
  ]);
}

fs.mkdirSync(outDir, { recursive: true });
for (const [name, size] of [
  ['icon-192.png', 192],
  ['icon-512.png', 512],
  ['apple-touch-icon.png', 180]
]) {
  fs.writeFileSync(path.join(outDir, name), makePng(size));
  console.log('geschrieben:', name, size);
}
