import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const ICONS_DIR = path.resolve(process.cwd(), 'public', 'icons');

const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n += 1) {
  let c = n;
  for (let k = 0; k < 8; k += 1) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC_TABLE[n] = c >>> 0;
}

function crc32(buffer) {
  let c = 0xffffffff;
  for (let i = 0; i < buffer.length; i += 1) {
    c = CRC_TABLE[(c ^ buffer[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0; // filter none
    rgba.copy(raw, rowStart + 1, y * stride, (y + 1) * stride);
  }

  const compressed = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', compressed),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function sdRoundedBox(px, py, cx, cy, hw, hh, r) {
  const qx = Math.abs(px - cx) - hw + r;
  const qy = Math.abs(py - cy) - hh + r;
  const out = Math.hypot(Math.max(qx, 0), Math.max(qy, 0));
  const inside = Math.min(Math.max(qx, qy), 0);
  return out + inside - r;
}

function sdSegment(px, py, ax, ay, bx, by) {
  const pax = px - ax;
  const pay = py - ay;
  const bax = bx - ax;
  const bay = by - ay;
  const denom = bax * bax + bay * bay || 1;
  const h = clamp((pax * bax + pay * bay) / denom, 0, 1);
  return Math.hypot(pax - bax * h, pay - bay * h);
}

function blendOver(dst, idx, r, g, b, a) {
  const srcA = clamp(a, 0, 1);
  if (srcA <= 0) return;
  const dstA = dst[idx + 3] / 255;
  const outA = srcA + dstA * (1 - srcA);
  if (outA <= 0) return;
  const invOutA = 1 / outA;
  dst[idx] = Math.round((r * srcA + dst[idx] * dstA * (1 - srcA)) * invOutA);
  dst[idx + 1] = Math.round((g * srcA + dst[idx + 1] * dstA * (1 - srcA)) * invOutA);
  dst[idx + 2] = Math.round((b * srcA + dst[idx + 2] * dstA * (1 - srcA)) * invOutA);
  dst[idx + 3] = Math.round(outA * 255);
}

function renderIcon(size, { maskable = false, square = false } = {}) {
  const rgba = Buffer.alloc(size * size * 4);
  const aa = 1.5 / size;

  // Safe scale for maskable icons (keep core symbol within 64% central zone)
  const scale = maskable ? 0.72 : 0.88;
  const mapCoord = (u) => (u - 0.5) / scale + 0.5;

  for (let y = 0; y < size; y += 1) {
    const v = (y + 0.5) / size;
    for (let x = 0; x < size; x += 1) {
      const u = (x + 0.5) / size;
      const idx = (y * size + x) * 4;

      // Background tile: solid work-blue #1d4ed8 with subtle top-to-bottom industrial depth
      let bgAlpha = 1;
      if (!maskable && !square) {
        const dBg = sdRoundedBox(u, v, 0.5, 0.5, 0.46, 0.46, 0.14);
        bgAlpha = 1 - smoothstep(-aa, aa, dBg);
      }

      if (bgAlpha > 0) {
        const shade = clamp((v - 0.1) * 0.18, 0, 0.16);
        const bgR = Math.round(29 * (1 - shade) + 20 * shade);
        const bgG = Math.round(78 * (1 - shade) + 56 * shade);
        const bgB = Math.round(216 * (1 - shade) + 178 * shade);
        blendOver(rgba, idx, bgR, bgG, bgB, bgAlpha);
      } else {
        continue;
      }

      const mu = mapCoord(u);
      const mv = mapCoord(v);

      // Industrial carton / stock box outer silhouette (white stroke)
      const boxOuter = sdRoundedBox(mu, mv, 0.5, 0.51, 0.30, 0.28, 0.055);
      const boxInner = sdRoundedBox(mu, mv, 0.5, 0.51, 0.235, 0.215, 0.025);
      const boxRing = Math.max(boxOuter, -boxInner);
      const boxAlpha = (1 - smoothstep(-aa, aa, boxRing)) * bgAlpha;
      if (boxAlpha > 0) {
        blendOver(rgba, idx, 255, 255, 255, boxAlpha);
      }

      // Top lid horizontal line of the box
      const lidDist = sdSegment(mu, mv, 0.22, 0.365, 0.78, 0.365) - 0.024;
      const lidClip = boxOuter;
      const lidAlpha =
        (1 - smoothstep(-aa, aa, Math.max(lidDist, lidClip))) * bgAlpha;
      if (lidAlpha > 0) {
        blendOver(rgba, idx, 255, 255, 255, lidAlpha);
      }

      // Top center box tape notch
      const tapeDist = sdRoundedBox(mu, mv, 0.5, 0.305, 0.055, 0.055, 0.012);
      const tapeAlpha = (1 - smoothstep(-aa, aa, tapeDist)) * bgAlpha;
      if (tapeAlpha > 0) {
        blendOver(rgba, idx, 191, 219, 254, tapeAlpha);
      }

      // Bold check mark inside the stock box
      const seg1 = sdSegment(mu, mv, 0.37, 0.56, 0.47, 0.655) - 0.036;
      const seg2 = sdSegment(mu, mv, 0.47, 0.655, 0.655, 0.465) - 0.036;
      const checkDist = Math.min(seg1, seg2);
      const checkAlpha = (1 - smoothstep(-aa, aa, checkDist)) * bgAlpha;
      if (checkAlpha > 0) {
        blendOver(rgba, idx, 255, 255, 255, checkAlpha);
      }
    }
  }

  return encodePng(size, size, rgba);
}

fs.mkdirSync(ICONS_DIR, { recursive: true });

const targets = [
  { file: 'icon-192.png', size: 192, options: { maskable: false } },
  { file: 'icon-512.png', size: 512, options: { maskable: false } },
  { file: 'icon-192-maskable.png', size: 192, options: { maskable: true } },
  { file: 'icon-512-maskable.png', size: 512, options: { maskable: true } },
  { file: 'apple-touch-icon.png', size: 180, options: { maskable: false, square: true } },
];

for (const target of targets) {
  const png = renderIcon(target.size, target.options);
  fs.writeFileSync(path.join(ICONS_DIR, target.file), png);
}

console.log(`Generated ${targets.length} PWA icons in ${ICONS_DIR}`);
