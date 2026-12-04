import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

// Crisp anti-aliased Focus Ring icon renderer (matches top-left .quest-logo: dark ring + glacier dot on icy silver squircle)
function renderIconRGBA(size) {
  const buf = Buffer.alloc(size * size * 4);
  const s = size;

  // Colors
  const bgTop = [246, 249, 253]; // #F6F9FD icy silver start
  const bgBot = [232, 238, 247]; // #E8EEF7 icy silver end
  const borderCol = [205, 216, 230]; // subtle frosted border
  const ringCol = [30, 37, 56]; // #1E2538 deep slate foreground
  const dotCol = [56, 158, 230]; // #389EE6 glacier blue

  // Geometry in normalized [0..1] coords
  const cx = 0.5;
  const cy = 0.53;
  const ringR = 0.275;
  const ringHalfW = 0.042;

  // Glacier dot at top-right of ring (matches .quest-logo::after)
  const angle = -Math.PI * 0.38;
  const dotX = cx + ringR * Math.cos(angle);
  const dotY = cy + ringR * Math.sin(angle);
  const dotR = 0.088;
  const dotHaloR = 0.122;

  const cornerR = 0.23;

  function sdRoundedBox(px, py, bx, by, r) {
    const qx = Math.abs(px) - bx + r;
    const qy = Math.abs(py) - by + r;
    return (
      Math.min(Math.max(qx, qy), 0) +
      Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) -
      r
    );
  }

  function clamp01(v) {
    return v < 0 ? 0 : v > 1 ? 1 : v;
  }

  function smoothCov(dist, pxSize) {
    return clamp01(0.5 - dist / pxSize);
  }

  function blend(dstR, dstG, dstB, srcR, srcG, srcB, alpha) {
    const inv = 1 - alpha;
    return [
      dstR * inv + srcR * alpha,
      dstG * inv + srcG * alpha,
      dstB * inv + srcB * alpha,
    ];
  }

  const pxSize = 1 / s;

  for (let y = 0; y < s; y++) {
    const ny = (y + 0.5) / s;
    for (let x = 0; x < s; x++) {
      const nx = (x + 0.5) / s;
      const idx = (y * s + x) * 4;

      // Squircle distance
      const dBox = sdRoundedBox(nx - 0.5, ny - 0.5, 0.45, 0.45, cornerR);
      const boxCov = smoothCov(dBox, pxSize);
      if (boxCov <= 0) {
        buf[idx] = 0;
        buf[idx + 1] = 0;
        buf[idx + 2] = 0;
        buf[idx + 3] = 0;
        continue;
      }

      // Vertical gradient background
      const t = clamp01((ny - 0.05) / 0.9);
      let r = bgTop[0] * (1 - t) + bgBot[0] * t;
      let g = bgTop[1] * (1 - t) + bgBot[1] * t;
      let b = bgTop[2] * (1 - t) + bgBot[2] * t;

      // Inner border stroke
      const dBorder = Math.abs(dBox + pxSize * 0.8) - pxSize * 0.6;
      const borderCov = smoothCov(dBorder, pxSize) * 0.65;
      [r, g, b] = blend(r, g, b, borderCol[0], borderCol[1], borderCol[2], borderCov);

      // Ring distance
      const distCenter = Math.hypot(nx - cx, ny - cy);
      const dRing = Math.abs(distCenter - ringR) - ringHalfW;
      const ringCov = smoothCov(dRing, pxSize);
      [r, g, b] = blend(r, g, b, ringCol[0], ringCol[1], ringCol[2], ringCov);

      // Icy silver cutout halo around glacier dot
      const distDot = Math.hypot(nx - dotX, ny - dotY);
      const dHalo = distDot - dotHaloR;
      const haloCov = smoothCov(dHalo, pxSize);
      [r, g, b] = blend(r, g, b, bgTop[0], bgTop[1], bgTop[2], haloCov);

      // Glacier blue dot
      const dDot = distDot - dotR;
      const dotCov = smoothCov(dDot, pxSize);
      [r, g, b] = blend(r, g, b, dotCol[0], dotCol[1], dotCol[2], dotCov);

      buf[idx] = Math.round(r);
      buf[idx + 1] = Math.round(g);
      buf[idx + 2] = Math.round(b);
      buf[idx + 3] = Math.round(boxCov * 255);
    }
  }

  return buf;
}

// CRC32 for PNG chunks
const crcTable = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  crcTable[n] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, "ascii");
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePNG(size, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const rawRows = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) {
    const rowStart = y * (size * 4 + 1);
    rawRows[rowStart] = 0; // filter type 0
    rgba.copy(rawRows, rowStart + 1, y * size * 4, (y + 1) * size * 4);
  }
  const compressed = zlib.deflateSync(rawRows, { level: 9 });

  return Buffer.concat([
    signature,
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", compressed),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

// 32-bit BGRA DIB frame for maximum Windows .ico compatibility at 16, 32, 48, 64
function encodeDIB(size, rgba) {
  const headerSize = 40;
  const xorSize = size * size * 4;
  const andRowBytes = Math.ceil(size / 32) * 4;
  const andSize = andRowBytes * size;
  const dib = Buffer.alloc(headerSize + xorSize + andSize);

  dib.writeUInt32LE(headerSize, 0);
  dib.writeInt32LE(size, 4);
  dib.writeInt32LE(size * 2, 8); // XOR + AND height
  dib.writeUInt16LE(1, 12); // planes
  dib.writeUInt16LE(32, 14); // 32 bpp
  dib.writeUInt32LE(0, 16); // BI_RGB
  dib.writeUInt32LE(xorSize + andSize, 20);

  // Bottom-up BGRA pixels
  for (let y = 0; y < size; y++) {
    const srcY = size - 1 - y;
    for (let x = 0; x < size; x++) {
      const srcIdx = (srcY * size + x) * 4;
      const dstIdx = headerSize + (y * size + x) * 4;
      dib[dstIdx] = rgba[srcIdx + 2]; // B
      dib[dstIdx + 1] = rgba[srcIdx + 1]; // G
      dib[dstIdx + 2] = rgba[srcIdx]; // R
      dib[dstIdx + 3] = rgba[srcIdx + 3]; // A
    }
  }
  return dib;
}

function buildICO(sizes) {
  const frames = sizes.map((sz) => {
    const rgba = renderIconRGBA(sz);
    const data = sz >= 256 ? encodePNG(sz, rgba) : encodeDIB(sz, rgba);
    return { size: sz, data };
  });

  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2); // ICO
  header.writeUInt16LE(frames.length, 4);

  const dirEntries = Buffer.alloc(frames.length * 16);
  let offset = 6 + frames.length * 16;

  frames.forEach((f, i) => {
    const pos = i * 16;
    dirEntries[pos] = f.size === 256 ? 0 : f.size;
    dirEntries[pos + 1] = f.size === 256 ? 0 : f.size;
    dirEntries[pos + 2] = 0;
    dirEntries[pos + 3] = 0;
    dirEntries.writeUInt16LE(1, pos + 4);
    dirEntries.writeUInt16LE(32, pos + 6);
    dirEntries.writeUInt32LE(f.data.length, pos + 8);
    dirEntries.writeUInt32LE(offset, pos + 12);
    offset += f.data.length;
  });

  return Buffer.concat([header, dirEntries, ...frames.map((f) => f.data)]);
}

const publicDir = path.resolve(process.cwd(), "public");
fs.mkdirSync(publicDir, { recursive: true });

const icoBuffer = buildICO([16, 32, 48, 64, 256]);
fs.writeFileSync(path.join(publicDir, "focus-icon.ico"), icoBuffer);
fs.writeFileSync(path.join(publicDir, "favicon.ico"), icoBuffer);

const png256 = encodePNG(256, renderIconRGBA(256));
fs.writeFileSync(path.join(publicDir, "icon.png"), png256);

console.log(
  `Generated Focus Ring icons: focus-icon.ico (${icoBuffer.length} bytes), favicon.ico, icon.png (${png256.length} bytes)`,
);
