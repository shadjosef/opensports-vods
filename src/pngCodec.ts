// Pure-TypeScript PNG decoder & encoder backed by Node's native zlib (via nodejs_compat).
// Zero WASM dependencies; enforces explicit compressed & decompressed size bounds.
import { deflateSync, inflateSync } from "node:zlib";

export interface RgbaImage {
  width: number;
  height: number;
  data: Uint8Array; // RGBA, length = width * height * 4
}

const PNG_SIG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
const MAX_IDAT_BYTES = 2 * 1024 * 1024;
const MAX_DECOMPRESSED_BYTES = 4 * 1024 * 1024;

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(typeBytes: Uint8Array, data: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < typeBytes.length; i++) {
    c = CRC_TABLE[(c ^ typeBytes[i]) & 0xff] ^ (c >>> 8);
  }
  for (let i = 0; i < data.length; i++) {
    c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function readU32BE(buf: Uint8Array, off: number): number {
  return ((buf[off] << 24) | (buf[off + 1] << 16) | (buf[off + 2] << 8) | buf[off + 3]) >>> 0;
}

function writeU32BE(buf: Uint8Array, off: number, val: number): void {
  buf[off] = (val >>> 24) & 0xff;
  buf[off + 1] = (val >>> 16) & 0xff;
  buf[off + 2] = (val >>> 8) & 0xff;
  buf[off + 3] = val & 0xff;
}

export async function zlibDecompress(
  data: Uint8Array,
  maxOutputLength = MAX_DECOMPRESSED_BYTES,
): Promise<Uint8Array> {
  const out = inflateSync(data, { maxOutputLength });
  return new Uint8Array(out.buffer, out.byteOffset, out.byteLength);
}

export async function zlibCompress(data: Uint8Array): Promise<Uint8Array> {
  const out = deflateSync(data, { level: 1 });
  return new Uint8Array(out.buffer, out.byteOffset, out.byteLength);
}

function paethPredictor(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

export async function decodePng(bytes: Uint8Array): Promise<RgbaImage | null> {
  if (bytes.length < 33 || bytes.length > MAX_IDAT_BYTES + 65536) return null;
  for (let i = 0; i < 8; i++) {
    if (bytes[i] !== PNG_SIG[i]) return null;
  }

  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  let interlace = 0;
  let plte: Uint8Array | null = null;
  let trns: Uint8Array | null = null;
  const idatParts: Uint8Array[] = [];
  let idatTotal = 0;

  let off = 8;
  while (off + 12 <= bytes.length) {
    const len = readU32BE(bytes, off);
    const type = String.fromCharCode(bytes[off + 4], bytes[off + 5], bytes[off + 6], bytes[off + 7]);
    const dataStart = off + 8;
    const dataEnd = dataStart + len;
    if (len > MAX_IDAT_BYTES || dataEnd + 4 > bytes.length) return null;

    if (type === "IHDR" && len >= 13) {
      width = readU32BE(bytes, dataStart);
      height = readU32BE(bytes, dataStart + 4);
      bitDepth = bytes[dataStart + 8];
      colorType = bytes[dataStart + 9];
      interlace = bytes[dataStart + 12];
    } else if (type === "PLTE") {
      plte = bytes.subarray(dataStart, dataEnd);
    } else if (type === "tRNS") {
      trns = bytes.subarray(dataStart, dataEnd);
    } else if (type === "IDAT") {
      idatTotal += len;
      if (idatTotal > MAX_IDAT_BYTES) return null;
      idatParts.push(bytes.subarray(dataStart, dataEnd));
    } else if (type === "IEND") {
      break;
    }
    off = dataEnd + 4;
  }

  if (width <= 0 || height <= 0 || width > 1024 || height > 1024) return null;
  if (interlace !== 0 || (bitDepth !== 8 && bitDepth !== 16)) return null;
  if (idatTotal === 0) return null;

  const channels =
    colorType === 6 ? 4 : colorType === 2 ? 3 : colorType === 4 ? 2 : colorType === 0 || colorType === 3 ? 1 : 0;
  if (channels === 0) return null;

  const bpp = channels * (bitDepth === 16 ? 2 : 1);
  const stride = width * bpp;
  const expectedRawLen = height * (stride + 1);
  if (expectedRawLen > MAX_DECOMPRESSED_BYTES) return null;

  const compressed = new Uint8Array(idatTotal);
  let pos = 0;
  for (const part of idatParts) {
    compressed.set(part, pos);
    pos += part.byteLength;
  }

  let raw: Uint8Array;
  try {
    raw = await zlibDecompress(compressed, expectedRawLen + 64);
  } catch {
    return null;
  }
  if (raw.length < expectedRawLen) return null;

  const recon = new Uint8Array(height * stride);
  for (let y = 0; y < height; y++) {
    const fType = raw[y * (stride + 1)];
    const srcOff = y * (stride + 1) + 1;
    const dstOff = y * stride;
    const prevOff = (y - 1) * stride;

    if (fType === 0) {
      recon.set(raw.subarray(srcOff, srcOff + stride), dstOff);
    } else if (fType === 1) {
      for (let x = 0; x < stride; x++) {
        const left = x >= bpp ? recon[dstOff + x - bpp] : 0;
        recon[dstOff + x] = (raw[srcOff + x] + left) & 0xff;
      }
    } else if (fType === 2) {
      for (let x = 0; x < stride; x++) {
        const up = y > 0 ? recon[prevOff + x] : 0;
        recon[dstOff + x] = (raw[srcOff + x] + up) & 0xff;
      }
    } else if (fType === 3) {
      for (let x = 0; x < stride; x++) {
        const left = x >= bpp ? recon[dstOff + x - bpp] : 0;
        const up = y > 0 ? recon[prevOff + x] : 0;
        recon[dstOff + x] = (raw[srcOff + x] + ((left + up) >>> 1)) & 0xff;
      }
    } else if (fType === 4) {
      for (let x = 0; x < stride; x++) {
        const left = x >= bpp ? recon[dstOff + x - bpp] : 0;
        const up = y > 0 ? recon[prevOff + x] : 0;
        const upLeft = x >= bpp && y > 0 ? recon[prevOff + x - bpp] : 0;
        recon[dstOff + x] = (raw[srcOff + x] + paethPredictor(left, up, upLeft)) & 0xff;
      }
    } else {
      return null;
    }
  }

  const out = new Uint8Array(width * height * 4);
  const step = bitDepth === 16 ? 2 : 1;

  if (colorType === 6 && bitDepth === 8) {
    out.set(recon);
  } else if (colorType === 6 && bitDepth === 16) {
    for (let i = 0, j = 0; i < out.length; i += 4, j += 8) {
      out[i] = recon[j];
      out[i + 1] = recon[j + 2];
      out[i + 2] = recon[j + 4];
      out[i + 3] = recon[j + 6];
    }
  } else if (colorType === 2) {
    for (let i = 0, j = 0; i < out.length; i += 4, j += 3 * step) {
      out[i] = recon[j];
      out[i + 1] = recon[j + step];
      out[i + 2] = recon[j + 2 * step];
      out[i + 3] = 255;
    }
  } else if (colorType === 4) {
    for (let i = 0, j = 0; i < out.length; i += 4, j += 2 * step) {
      const g = recon[j];
      out[i] = g;
      out[i + 1] = g;
      out[i + 2] = g;
      out[i + 3] = recon[j + step];
    }
  } else if (colorType === 0) {
    for (let i = 0, j = 0; i < out.length; i += 4, j += step) {
      const g = recon[j];
      out[i] = g;
      out[i + 1] = g;
      out[i + 2] = g;
      out[i + 3] = 255;
    }
  } else if (colorType === 3 && plte) {
    for (let i = 0, j = 0; i < out.length; i += 4, j++) {
      const idx = recon[j];
      const pi = idx * 3;
      out[i] = pi + 2 < plte.length ? plte[pi] : 0;
      out[i + 1] = pi + 2 < plte.length ? plte[pi + 1] : 0;
      out[i + 2] = pi + 2 < plte.length ? plte[pi + 2] : 0;
      out[i + 3] = trns && idx < trns.length ? trns[idx] : 255;
    }
  } else {
    return null;
  }

  return { width, height, data: out };
}

function makeChunk(typeStr: string, payload: Uint8Array): Uint8Array {
  const chunk = new Uint8Array(12 + payload.length);
  writeU32BE(chunk, 0, payload.length);
  const typeBytes = new Uint8Array([
    typeStr.charCodeAt(0),
    typeStr.charCodeAt(1),
    typeStr.charCodeAt(2),
    typeStr.charCodeAt(3),
  ]);
  chunk.set(typeBytes, 4);
  chunk.set(payload, 8);
  writeU32BE(chunk, 8 + payload.length, crc32(typeBytes, payload));
  return chunk;
}

export async function encodePngRgb(width: number, height: number, rgb: Uint8Array): Promise<Uint8Array> {
  const rowBytes = width * 3;
  // Filter type 1 (Sub) compresses smooth horizontal/radial gradients efficiently
  const filtered = new Uint8Array(height * (rowBytes + 1));
  for (let y = 0; y < height; y++) {
    const dst = y * (rowBytes + 1);
    const src = y * rowBytes;
    filtered[dst] = 1;
    filtered[dst + 1] = rgb[src];
    filtered[dst + 2] = rgb[src + 1];
    filtered[dst + 3] = rgb[src + 2];
    for (let x = 3; x < rowBytes; x++) {
      filtered[dst + 1 + x] = (rgb[src + x] - rgb[src + x - 3]) & 0xff;
    }
  }

  const compressed = await zlibCompress(filtered);

  const ihdr = new Uint8Array(13);
  writeU32BE(ihdr, 0, width);
  writeU32BE(ihdr, 4, height);
  ihdr[8] = 8;
  ihdr[9] = 2; // RGB
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const ihdrChunk = makeChunk("IHDR", ihdr);
  const idatChunk = makeChunk("IDAT", compressed);
  const iendChunk = makeChunk("IEND", new Uint8Array(0));

  const png = new Uint8Array(PNG_SIG.length + ihdrChunk.length + idatChunk.length + iendChunk.length);
  let p = 0;
  png.set(PNG_SIG, p);
  p += PNG_SIG.length;
  png.set(ihdrChunk, p);
  p += ihdrChunk.length;
  png.set(idatChunk, p);
  p += idatChunk.length;
  png.set(iendChunk, p);
  return png;
}
