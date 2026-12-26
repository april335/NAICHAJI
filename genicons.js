// 零依赖生成 PWA 图标：深色手机 + 绿色聊天气泡
const zlib = require('zlib');
const fs = require('fs');
const path = require('path');

const DARK = [13, 16, 20];      // #0d1014
const LIGHT = [246, 247, 248];  // #f6f7f8
const GREEN = [7, 193, 96];     // #07c160

function crc32(buf) {
  let table = [];
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; table[n] = c >>> 0; }
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) crc = table[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length, 0);
  const t = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
  return Buffer.concat([len, t, data, crc]);
}
function encodePNG(w, h, rgba) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const stride = w * 4;
  const raw = Buffer.alloc((stride + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (stride + 1)] = 0;
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, y * stride + stride);
  }
  const idat = zlib.deflateSync(raw);
  return Buffer.concat([sig, chunk('IHDR', ihdr), chunk('IDAT', idat), chunk('IEND', Buffer.alloc(0))]);
}
function rr(px, py, x0, y0, x1, y1, r) {
  if (px < x0 || px > x1 || py < y0 || py > y1) return false;
  const cx = px < (x0 + r) ? x0 + r : (px > (x1 - r) ? x1 - r : px);
  const cy = py < (y0 + r) ? y0 + r : (py > (y1 - r) ? y1 - r : py);
  const dx = px - cx, dy = py - cy;
  return dx * dx + dy * dy <= r * r;
}
function shape(px, py, s, mask) {
  if (!mask && !rr(px, py, 0, 0, s, s, s * 0.22)) return [0, 0, 0, 0];
  let col = DARK;
  const cx = s / 2;
  const pw = mask ? s * 0.40 : s * 0.50;
  const ph = mask ? s * 0.53 : s * 0.66;
  const px0 = cx - pw / 2, px1 = cx + pw / 2;
  const py0 = s * 0.17, py1 = py0 + ph, pr = s * 0.09;
  const bw = mask ? s * 0.27 : s * 0.34, bh = mask ? s * 0.14 : s * 0.18;
  const bx0 = cx - bw / 2, bx1 = cx + bw / 2, by0 = s * 0.30, by1 = by0 + bh, br = s * 0.05;
  if (rr(px, py, px0, py0, px1, py1, pr)) col = LIGHT;
  if (rr(px, py, bx0, by0, bx1, by1, br)) col = GREEN;
  return [col[0], col[1], col[2], 255];
}
function render(s, mask) {
  const out = Buffer.alloc(s * s * 4);
  const ss = 2;
  for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
    let cr = 0, cg = 0, cb = 0, ca = 0;
    for (let sy = 0; sy < ss; sy++) for (let sx = 0; sx < ss; sx++) {
      const px = x + (sx + 0.5) / ss, py = y + (sy + 0.5) / ss;
      const c = shape(px, py, s, mask);
      cr += c[0] * c[3]; cg += c[1] * c[3]; cb += c[2] * c[3]; ca += c[3];
    }
    const N = ss * ss;
    const avgA = ca / N;
    if (avgA === 0) { out[(y * s + x) * 4 + 3] = 0; continue; }
    out[(y * s + x) * 4] = Math.round(cr / ca);
    out[(y * s + x) * 4 + 1] = Math.round(cg / ca);
    out[(y * s + x) * 4 + 2] = Math.round(cb / ca);
    out[(y * s + x) * 4 + 3] = Math.round(avgA);
  }
  return encodePNG(s, s, out);
}

const outDir = path.join(__dirname, 'app', 'icons');
fs.mkdirSync(outDir, { recursive: true });
const jobs = [
  ['icon-192.png', 192, false],
  ['icon-512.png', 512, false],
  ['icon-maskable-512.png', 512, true],
  ['apple-touch-icon.png', 180, false],
];
for (const [name, size, mask] of jobs) {
  fs.writeFileSync(path.join(outDir, name), render(size, mask));
  console.log('wrote', name, size + 'px');
}
