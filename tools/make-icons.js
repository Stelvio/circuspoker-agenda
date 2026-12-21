// Génère les icônes PNG du site (pique doré sur fond vert foncé), sans dépendance.
const fs = require('fs');
const zlib = require('zlib');
const path = require('path');
const OUT = process.argv[2];

const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const c = Buffer.alloc(4); c.writeUInt32BE(crc(td));
  return Buffer.concat([len, td, c]);
}
function png(size, pixel) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    for (let x = 0; x < size; x++) raw.set(pixel(x, y), y * (size * 4 + 1) + 1 + x * 4);
  }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

// pique : cœur inversé + pied, coordonnées normalisées (-1..1)
function inSpade(u, v) {
  // cœur inversé : (x²+y²-1)³ - x²y³ <= 0 avec y vers le haut, on retourne y
  const x = u * 1.4, y = -(v + 0.22) * 1.4;
  const heart = Math.pow(x * x + y * y - 1, 3) - x * x * Math.pow(-y, 3) <= 0;
  // pied : trapèze sous le cœur
  const stem = v > 0.3 && v < 0.92 && Math.abs(u) < 0.05 + Math.pow((v - 0.3) / 0.62, 2) * 0.32;
  return heart || stem;
}
const BG = [13, 20, 18], GOLD = [217, 179, 91];
function draw(size, scale, rounded) {
  const S = 4; // suréchantillonnage
  return png(size, (px, py) => {
    let hit = 0, inside = 0;
    for (let i = 0; i < S; i++) for (let j = 0; j < S; j++) {
      const x = (px + (i + 0.5) / S) / size * 2 - 1, y = (py + (j + 0.5) / S) / size * 2 - 1;
      const r = 0.22; // coins arrondis
      const ax = Math.max(Math.abs(x) - (1 - r), 0), ay = Math.max(Math.abs(y) - (1 - r), 0);
      if (!rounded || ax * ax + ay * ay <= r * r) inside++;
      if (inSpade(x / scale, y / scale)) hit++;
    }
    const a = hit / (S * S), alpha = Math.round(255 * inside / (S * S));
    const c = BG.map((b, k) => Math.round(b + (GOLD[k] - b) * a));
    return [...c, alpha];
  });
}
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(OUT, 'icon-192.png'), draw(192, 0.62, true));
fs.writeFileSync(path.join(OUT, 'icon-512.png'), draw(512, 0.62, true));
fs.writeFileSync(path.join(OUT, 'icon-maskable-512.png'), draw(512, 0.5, false));
fs.writeFileSync(path.join(OUT, 'apple-touch-icon.png'), draw(180, 0.6, false));
console.log('icônes écrites dans', OUT);
