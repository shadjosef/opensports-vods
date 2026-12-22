import {
  FONT_ATLAS_ZLIB_B64,
  FONT_GLYPHS,
  FONT_LINE_HEIGHT,
  FONT_SIZE,
} from "./fontAtlas";
import { decodePng, encodePngRgb, zlibDecompress, type RgbaImage } from "./pngCodec";
import type { PosterTheme } from "./types";

interface Rgb {
  r: number;
  g: number;
  b: number;
}

interface ThemeColors {
  bgTop: Rgb;
  bgBot: Rgb;
  accent1: Rgb;
  accent2: Rgb;
  pillBg: Rgb;
  pillText: Rgb;
}

function hexRgb(hex: string): Rgb {
  const c = hex.replace(/^#/, "");
  return {
    r: parseInt(c.slice(0, 2), 16) || 0,
    g: parseInt(c.slice(2, 4), 16) || 0,
    b: parseInt(c.slice(4, 6), 16) || 0,
  };
}

export function parseOptionalHex(hex?: string): Rgb | null {
  if (!hex || !/^[0-9a-f]{6}$/i.test(hex)) return null;
  return hexRgb(hex);
}

const THEMES: Record<PosterTheme, ThemeColors> = {
  pl: { bgTop: hexRgb("1D0A38"), bgBot: hexRgb("05040A"), accent1: hexRgb("A855F7"), accent2: hexRgb("EC4899"), pillBg: hexRgb("2E0952"), pillText: hexRgb("F5D0FE") },
  ucl: { bgTop: hexRgb("081C4D"), bgBot: hexRgb("040710"), accent1: hexRgb("3B82F6"), accent2: hexRgb("38BDF8"), pillBg: hexRgb("172E6E"), pillText: hexRgb("DBEAFE") },
  laliga: { bgTop: hexRgb("300A14"), bgBot: hexRgb("080406"), accent1: hexRgb("F43F5E"), accent2: hexRgb("FB923C"), pillBg: hexRgb("6B102C"), pillText: hexRgb("FFE4E6") },
  seriea: { bgTop: hexRgb("072447"), bgBot: hexRgb("040812"), accent1: hexRgb("0EA5E9"), accent2: hexRgb("38BDF8"), pillBg: hexRgb("0C3C5E"), pillText: hexRgb("E0F2FE") },
  bundesliga: { bgTop: hexRgb("30080B"), bgBot: hexRgb("090405"), accent1: hexRgb("EF4444"), accent2: hexRgb("F87171"), pillBg: hexRgb("6B1515"), pillText: hexRgb("FEE2E2") },
  ligue1: { bgTop: hexRgb("0E1E47"), bgBot: hexRgb("050812"), accent1: hexRgb("6366F1"), accent2: hexRgb("A5B4FC"), pillBg: hexRgb("27246B"), pillText: hexRgb("E0E7FF") },
  cup: { bgTop: hexRgb("072E22"), bgBot: hexRgb("040A08"), accent1: hexRgb("10B981"), accent2: hexRgb("F59E0B"), pillBg: hexRgb("064232"), pillText: hexRgb("D1FAE5") },
  football: { bgTop: hexRgb("08291E"), bgBot: hexRgb("040A08"), accent1: hexRgb("22C55E"), accent2: hexRgb("34D399"), pillBg: hexRgb("124426"), pillText: hexRgb("DCFCE7") },
  club: { bgTop: hexRgb("0F1D36"), bgBot: hexRgb("04070D"), accent1: hexRgb("38BDF8"), accent2: hexRgb("818CF8"), pillBg: hexRgb("1B2840"), pillText: hexRgb("E2E8F0") },
  ufc: { bgTop: hexRgb("30070B"), bgBot: hexRgb("080405"), accent1: hexRgb("EF4444"), accent2: hexRgb("F97316"), pillBg: hexRgb("6E1417"), pillText: hexRgb("FECACA") },
  boxing: { bgTop: hexRgb("2E1E06"), bgBot: hexRgb("090704"), accent1: hexRgb("F59E0B"), accent2: hexRgb("FDE047"), pillBg: hexRgb("63300D"), pillText: hexRgb("FEF3C7") },
  f1: { bgTop: hexRgb("330508"), bgBot: hexRgb("080405"), accent1: hexRgb("E10600"), accent2: hexRgb("FF4D4F"), pillBg: hexRgb("701212"), pillText: hexRgb("FFFFFF") },
  motogp: { bgTop: hexRgb("260824"), bgBot: hexRgb("080409"), accent1: hexRgb("F43F5E"), accent2: hexRgb("F59E0B"), pillBg: hexRgb("6E1438"), pillText: hexRgb("FCE7F3") },
  nba: { bgTop: hexRgb("301606"), bgBot: hexRgb("090504"), accent1: hexRgb("F97316"), accent2: hexRgb("FBBF24"), pillBg: hexRgb("6B260E"), pillText: hexRgb("FFEDD5") },
  nfl: { bgTop: hexRgb("06291E"), bgBot: hexRgb("04090C"), accent1: hexRgb("10B981"), accent2: hexRgb("38BDF8"), pillBg: hexRgb("064F3B"), pillText: hexRgb("D1FAE5") },
  nhl: { bgTop: hexRgb("062436"), bgBot: hexRgb("04080E"), accent1: hexRgb("06B6D4"), accent2: hexRgb("67E8F9"), pillBg: hexRgb("124154"), pillText: hexRgb("CFFAFE") },
  tennis: { bgTop: hexRgb("0E2E0E"), bgBot: hexRgb("040A05"), accent1: hexRgb("84CC16"), accent2: hexRgb("22C55E"), pillBg: hexRgb("2C4510"), pillText: hexRgb("ECFCCB") },
  other: { bgTop: hexRgb("1A2130"), bgBot: hexRgb("06080D"), accent1: hexRgb("64748B"), accent2: hexRgb("94A3B8"), pillBg: hexRgb("1E293B"), pillText: hexRgb("E2E8F0") },
};

let fontAtlasPromise: Promise<Uint8Array> | null = null;
function getFontAtlas(): Promise<Uint8Array> {
  if (!fontAtlasPromise) {
    fontAtlasPromise = (async () => {
      const binStr = atob(FONT_ATLAS_ZLIB_B64);
      const bytes = new Uint8Array(binStr.length);
      for (let i = 0; i < binStr.length; i++) bytes[i] = binStr.charCodeAt(i);
      return zlibDecompress(bytes, 512 * 1024);
    })().catch((err) => {
      fontAtlasPromise = null;
      throw err;
    });
  }
  return fontAtlasPromise;
}

function resolveGlyphChar(rawCh: string): string {
  if (FONT_GLYPHS[rawCh]) return rawCh;
  if (rawCh === "ß") return "S";
  if (rawCh === "ı") return "I";
  const folded = rawCh
    .replace(/ø/g, "o")
    .replace(/Ø/g, "O")
    .replace(/ł/g, "l")
    .replace(/Ł/g, "L")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
  return FONT_GLYPHS[folded] ? folded : " ";
}

function contrastTextOnBg(bg: Rgb): Rgb {
  const lum = 0.299 * bg.r + 0.587 * bg.g + 0.114 * bg.b;
  return lum > 165 ? { r: 16, g: 20, b: 30 } : { r: 255, g: 255, b: 255 };
}

class RgbCanvas {
  readonly width: number;
  readonly height: number;
  readonly buf: Uint8Array;

  constructor(width: number, height: number) {
    this.width = width;
    this.height = height;
    this.buf = new Uint8Array(width * height * 3);
  }

  blendPixel(x: number, y: number, r: number, g: number, b: number, a: number): void {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height || a <= 0) return;
    const i = (y * this.width + x) * 3;
    if (a >= 1) {
      this.buf[i] = r;
      this.buf[i + 1] = g;
      this.buf[i + 2] = b;
      return;
    }
    const inv = 1 - a;
    this.buf[i] = (this.buf[i] * inv + r * a + 0.5) | 0;
    this.buf[i + 1] = (this.buf[i + 1] * inv + g * a + 0.5) | 0;
    this.buf[i + 2] = (this.buf[i + 2] * inv + b * a + 0.5) | 0;
  }

  // Cinematic photography backdrop plate compositor with OLED scrim & live dual-club lighting wash
  fillCinemaPlate(
    plate: RgbaImage,
    mode: "poster" | "banner" | "hub",
    g1: { x: number; y: number; r: number; color: Rgb; strength: number },
    g2: { x: number; y: number; r: number; color: Rgb; strength: number },
  ): void {
    const w = this.width;
    const h = this.height;
    const sw = plate.width;
    const sh = plate.height;
    const src = plate.data;
    const buf = this.buf;
    const invW = sw / w;
    const invH = sh / h;
    const invWm1 = 1 / Math.max(1, w - 1);
    const invHm1 = 1 / Math.max(1, h - 1);
    const r1Sq = g1.r * g1.r;
    const invR1Sq = 1 / r1Sq;
    const r2Sq = g2.r * g2.r;
    const invR2Sq = 1 / r2Sq;
    const c1r = g1.color.r * g1.strength;
    const c1g = g1.color.g * g1.strength;
    const c1b = g1.color.b * g1.strength;
    const c2r = g2.color.r * g2.strength;
    const c2g = g2.color.g * g2.strength;
    const c2b = g2.color.b * g2.strength;

    for (let y = 0; y < h; y++) {
      const ty = y * invHm1;
      const sy = (y + 0.5) * invH - 0.5;
      const y1 = sy < 0 ? 0 : sy >= sh - 1 ? sh - 1 : sy | 0;
      const y2 = y1 + 1 < sh ? y1 + 1 : y1;
      const fy = sy > y1 ? sy - y1 : 0;
      const row1 = y1 * sw;
      const row2 = y2 * sw;
      const dy1Sq = (y - g1.y) * (y - g1.y);
      const dy2Sq = (y - g2.y) * (y - g2.y);

      // Vertical exposure curve per layout mode
      let vExp = 0.84;
      if (mode === "poster") {
        if (ty < 0.14) {
          vExp = 0.62 + (ty / 0.14) * 0.24;
        } else if (ty < 0.40) {
          vExp = 0.86;
        } else {
          const u = (ty - 0.40) / 0.60;
          vExp = 0.86 * (1 - 0.84 * u ** 1.35);
        }
      } else if (mode === "banner") {
        vExp = ty > 0.52 ? 0.86 * (1 - 0.72 * ((ty - 0.52) / 0.48) ** 2) : 0.86;
      } else {
        // Hub cover: rich top-to-bottom visibility with gentle edge grounding
        vExp = ty > 0.72 ? 0.90 * (1 - 0.38 * ((ty - 0.72) / 0.28) ** 2) : 0.90;
      }

      let idx = y * w * 3;
      for (let x = 0; x < w; x++) {
        const tx = x * invWm1;
        const sx = (x + 0.5) * invW - 0.5;
        const x1 = sx < 0 ? 0 : sx >= sw - 1 ? sw - 1 : sx | 0;
        const x2 = x1 + 1 < sw ? x1 + 1 : x1;
        const fx = sx > x1 ? sx - x1 : 0;

        const i11 = (row1 + x1) * 4;
        const i21 = (row1 + x2) * 4;
        const i12 = (row2 + x1) * 4;
        const i22 = (row2 + x2) * 4;
        const w11 = (1 - fx) * (1 - fy);
        const w21 = fx * (1 - fy);
        const w12 = (1 - fx) * fy;
        const w22 = fx * fy;

        let rr = src[i11] * w11 + src[i21] * w21 + src[i12] * w12 + src[i22] * w22;
        let gg = src[i11 + 1] * w11 + src[i21 + 1] * w21 + src[i12 + 1] * w12 + src[i22 + 1] * w22;
        let bb = src[i11 + 2] * w11 + src[i21 + 2] * w21 + src[i12 + 2] * w12 + src[i22 + 2] * w22;

        // Horizontal cinema scrim for left-aligned text in hub & banner modes
        let exp = vExp;
        if (mode === "hub") {
          const leftScrim = tx < 0.62 ? 0.28 + 0.72 * ((tx / 0.62) ** 1.6) : 1.0;
          exp *= leftScrim;
        } else if (mode === "banner") {
          const leftScrim = tx < 0.44 ? 0.34 + 0.66 * (tx / 0.44) : 1.0;
          exp *= leftScrim;
        }

        rr = rr * exp + 4 * (1 - exp);
        gg = gg * exp + 5 * (1 - exp);
        bb = bb * exp + 9 * (1 - exp);

        // Live dual-club color atmospheric spotlight wash (screen-like highlight blend)
        const d1 = (x - g1.x) * (x - g1.x) + dy1Sq;
        if (d1 < r1Sq) {
          const f = 1 - d1 * invR1Sq;
          const k = f * f;
          rr += c1r * k;
          gg += c1g * k;
          bb += c1b * k;
        }
        const d2 = (x - g2.x) * (x - g2.x) + dy2Sq;
        if (d2 < r2Sq) {
          const f = 1 - d2 * invR2Sq;
          const k = f * f;
          rr += c2r * k;
          gg += c2g * k;
          bb += c2b * k;
        }

        buf[idx++] = rr > 255 ? 255 : rr | 0;
        buf[idx++] = gg > 255 ? 255 : gg | 0;
        buf[idx++] = bb > 255 ? 255 : bb | 0;
      }
    }
  }

  // Zero-sqrt polynomial radial falloff — visually identical smooth OLED glow, 5x faster!
  fillOledDualGlow(
    top: Rgb,
    bot: Rgb,
    g1: { x: number; y: number; r: number; color: Rgb; strength: number },
    g2: { x: number; y: number; r: number; color: Rgb; strength: number },
  ): void {
    const w = this.width;
    const h = this.height;
    const invH = 1 / Math.max(1, h - 1);
    const r1Sq = g1.r * g1.r;
    const invR1Sq = 1 / r1Sq;
    const r2Sq = g2.r * g2.r;
    const invR2Sq = 1 / r2Sq;
    const c1r = g1.color.r * g1.strength;
    const c1g = g1.color.g * g1.strength;
    const c1b = g1.color.b * g1.strength;
    const c2r = g2.color.r * g2.strength;
    const c2g = g2.color.g * g2.strength;
    const c2b = g2.color.b * g2.strength;
    const buf = this.buf;

    for (let y = 0; y < h; y++) {
      const ty = y * invH;
      const baseR = top.r + (bot.r - top.r) * ty;
      const baseG = top.g + (bot.g - top.g) * ty;
      const baseB = top.b + (bot.b - top.b) * ty;
      const dy1Sq = (y - g1.y) * (y - g1.y);
      const dy2Sq = (y - g2.y) * (y - g2.y);
      let idx = y * w * 3;

      for (let x = 0; x < w; x++) {
        let rr = baseR;
        let gg = baseG;
        let bb = baseB;

        const d1 = (x - g1.x) * (x - g1.x) + dy1Sq;
        if (d1 < r1Sq) {
          const f = 1 - d1 * invR1Sq;
          const k = f * f;
          rr += c1r * k;
          gg += c1g * k;
          bb += c1b * k;
        }

        const d2 = (x - g2.x) * (x - g2.x) + dy2Sq;
        if (d2 < r2Sq) {
          const f = 1 - d2 * invR2Sq;
          const k = f * f;
          rr += c2r * k;
          gg += c2g * k;
          bb += c2b * k;
        }

        buf[idx++] = rr > 255 ? 255 : rr | 0;
        buf[idx++] = gg > 255 ? 255 : gg | 0;
        buf[idx++] = bb > 255 ? 255 : bb | 0;
      }
    }
  }

  fillTopBar(barH: number, c1: Rgb, c2: Rgb): void {
    const w = this.width;
    const invW = 1 / Math.max(1, w - 1);
    for (let y = 0; y < barH && y < this.height; y++) {
      let idx = y * w * 3;
      for (let x = 0; x < w; x++) {
        const t = x * invW;
        this.buf[idx++] = (c1.r + (c2.r - c1.r) * t) | 0;
        this.buf[idx++] = (c1.g + (c2.g - c1.g) * t) | 0;
        this.buf[idx++] = (c1.b + (c2.b - c1.b) * t) | 0;
      }
    }
  }

  fillRect(x0: number, y0: number, rw: number, rh: number, color: Rgb, alpha: number): void {
    const xStart = Math.max(0, Math.floor(x0));
    const yStart = Math.max(0, Math.floor(y0));
    const xEnd = Math.min(this.width, Math.ceil(x0 + rw));
    const yEnd = Math.min(this.height, Math.ceil(y0 + rh));
    const inv = 1 - alpha;
    const cr = color.r * alpha;
    const cg = color.g * alpha;
    const cb = color.b * alpha;
    const buf = this.buf;
    const w = this.width;
    for (let y = yStart; y < yEnd; y++) {
      let idx = (y * w + xStart) * 3;
      for (let x = xStart; x < xEnd; x++) {
        buf[idx] = (buf[idx] * inv + cr + 0.5) | 0;
        buf[idx + 1] = (buf[idx + 1] * inv + cg + 0.5) | 0;
        buf[idx + 2] = (buf[idx + 2] * inv + cb + 0.5) | 0;
        idx += 3;
      }
    }
  }

  // Fast hollow frame (4 thin strips, zero interior loop!)
  drawThinFrame(pad: number, color: Rgb, alpha: number): void {
    const w = this.width;
    const h = this.height;
    this.fillRect(pad, pad, w - pad * 2, 1.5, color, alpha);
    this.fillRect(pad, h - pad - 1.5, w - pad * 2, 1.5, color, alpha);
    this.fillRect(pad, pad + 1.5, 1.5, h - pad * 2 - 3, color, alpha);
    this.fillRect(w - pad - 1.5, pad + 1.5, 1.5, h - pad * 2 - 3, color, alpha);
  }

  fillRoundedRect(
    x0: number,
    y0: number,
    rw: number,
    rh: number,
    radius: number,
    fill: Rgb,
    fillAlpha: number,
    border?: Rgb,
    borderAlpha = 0.7,
    borderWidth = 1.4,
  ): void {
    const r = Math.min(radius, rw / 2, rh / 2);
    const cx = x0 + rw / 2;
    const cy = y0 + rh / 2;
    const hx = rw / 2 - r;
    const hy = rh / 2 - r;
    const xStart = Math.max(0, Math.floor(x0 - 1));
    const yStart = Math.max(0, Math.floor(y0 - 1));
    const xEnd = Math.min(this.width, Math.ceil(x0 + rw + 1));
    const yEnd = Math.min(this.height, Math.ceil(y0 + rh + 1));

    for (let y = yStart; y < yEnd; y++) {
      const qy = Math.abs(y + 0.5 - cy) - hy;
      const my = qy > 0 ? qy : 0;
      const mySq = my * my;
      for (let x = xStart; x < xEnd; x++) {
        const qx = Math.abs(x + 0.5 - cx) - hx;
        const mx = qx > 0 ? qx : 0;
        const dist = (mx > 0 && my > 0 ? Math.sqrt(mx * mx + mySq) : Math.max(qx, qy)) - r;
        if (dist > 1) continue;
        const cov = dist < -0.5 ? 1 : Math.max(0, Math.min(1, 0.5 - dist));
        if (fillAlpha > 0) {
          this.blendPixel(x, y, fill.r, fill.g, fill.b, fillAlpha * cov);
        }
        if (border && dist > -(borderWidth + 0.6)) {
          const inner = Math.max(0, Math.min(1, dist + borderWidth + 0.5));
          const bCov = cov * inner;
          if (bCov > 0.01) {
            this.blendPixel(x, y, border.r, border.g, border.b, borderAlpha * bCov);
          }
        }
      }
    }
  }

  fillCircleGlow(cx: number, cy: number, radius: number, color: Rgb, peakAlpha: number): void {
    const xStart = Math.max(0, Math.floor(cx - radius));
    const yStart = Math.max(0, Math.floor(cy - radius));
    const xEnd = Math.min(this.width, Math.ceil(cx + radius));
    const yEnd = Math.min(this.height, Math.ceil(cy + radius));
    const rSq = radius * radius;
    const invRSq = 1 / rSq;
    for (let y = yStart; y < yEnd; y++) {
      const dySq = (y - cy) * (y - cy);
      for (let x = xStart; x < xEnd; x++) {
        const dSq = (x - cx) * (x - cx) + dySq;
        if (dSq >= rSq) continue;
        const t = 1 - dSq * invRSq;
        this.blendPixel(x, y, color.r, color.g, color.b, t * t * peakAlpha);
      }
    }
  }

  strokeCircle(cx: number, cy: number, radius: number, thickness: number, color: Rgb, alpha: number): void {
    const half = thickness / 2;
    const outer = radius + half + 1;
    const innerR = Math.max(0, radius - half - 1);
    const outerSq = outer * outer;
    const innerSq = innerR * innerR;
    const xStart = Math.max(0, Math.floor(cx - outer));
    const yStart = Math.max(0, Math.floor(cy - outer));
    const xEnd = Math.min(this.width, Math.ceil(cx + outer));
    const yEnd = Math.min(this.height, Math.ceil(cy + outer));
    for (let y = yStart; y < yEnd; y++) {
      const dy = y + 0.5 - cy;
      const dySq = dy * dy;
      for (let x = xStart; x < xEnd; x++) {
        const dx = x + 0.5 - cx;
        const dSq = dx * dx + dySq;
        if (dSq > outerSq || dSq < innerSq) continue;
        const d = Math.abs(Math.sqrt(dSq) - radius);
        const cov = Math.max(0, Math.min(1, half + 0.6 - d));
        if (cov > 0.01) this.blendPixel(x, y, color.r, color.g, color.b, alpha * cov);
      }
    }
  }

  drawDiagonalStripe(xTop: number, widthPx: number, slantPx: number, color: Rgb, alpha: number): void {
    const h = this.height;
    const invH = 1 / Math.max(1, h - 1);
    for (let y = 0; y < h; y++) {
      const xL = xTop - slantPx * (y * invH);
      const xStart = Math.max(0, Math.floor(xL));
      const xEnd = Math.min(this.width, Math.ceil(xL + widthPx));
      for (let x = xStart; x < xEnd; x++) {
        this.blendPixel(x, y, color.r, color.g, color.b, alpha);
      }
    }
  }

  drawBottomVignette(startYRatio: number, strength: number): void {
    const yStart = Math.floor(this.height * startYRatio);
    const invSpan = 1 / Math.max(1, this.height - yStart);
    const buf = this.buf;
    const w = this.width;
    for (let y = yStart; y < this.height; y++) {
      const t = (y - yStart) * invSpan;
      const inv = 1 - t * t * strength;
      let idx = y * w * 3;
      for (let x = 0; x < w; x++) {
        buf[idx] = (buf[idx] * inv) | 0;
        buf[idx + 1] = (buf[idx + 1] * inv) | 0;
        buf[idx + 2] = (buf[idx + 2] * inv) | 0;
        idx += 3;
      }
    }
  }

  drawImageFit(img: RgbaImage, cx: number, cy: number, maxW: number, maxH: number): void {
    const scale = Math.min(maxW / img.width, maxH / img.height);
    const dw = Math.max(1, Math.round(img.width * scale));
    const dh = Math.max(1, Math.round(img.height * scale));
    const x0 = Math.round(cx - dw / 2);
    const y0 = Math.round(cy - dh / 2);
    const sw = img.width;
    const sh = img.height;
    const src = img.data;
    const invDw = sw / dw;
    const invDh = sh / dh;

    for (let dy = 0; dy < dh; dy++) {
      const py = y0 + dy;
      if (py < 0 || py >= this.height) continue;
      const sy = (dy + 0.5) * invDh - 0.5;
      const y1 = sy < 0 ? 0 : sy >= sh - 1 ? sh - 1 : sy | 0;
      const y2 = y1 + 1 < sh ? y1 + 1 : y1;
      const fy = sy > y1 ? sy - y1 : 0;
      const row1 = y1 * sw;
      const row2 = y2 * sw;

      for (let dx = 0; dx < dw; dx++) {
        const px = x0 + dx;
        if (px < 0 || px >= this.width) continue;
        const sx = (dx + 0.5) * invDw - 0.5;
        const x1 = sx < 0 ? 0 : sx >= sw - 1 ? sw - 1 : sx | 0;
        const x2 = x1 + 1 < sw ? x1 + 1 : x1;
        const fx = sx > x1 ? sx - x1 : 0;

        const i11 = (row1 + x1) * 4;
        const i21 = (row1 + x2) * 4;
        const i12 = (row2 + x1) * 4;
        const i22 = (row2 + x2) * 4;

        const a11 = src[i11 + 3];
        const a21 = src[i21 + 3];
        const a12 = src[i12 + 3];
        const a22 = src[i22 + 3];
        if ((a11 | a21 | a12 | a22) === 0) continue;

        const w11 = (1 - fx) * (1 - fy);
        const w21 = fx * (1 - fy);
        const w12 = (1 - fx) * fy;
        const w22 = fx * fy;
        const aSum = a11 * w11 + a21 * w21 + a12 * w12 + a22 * w22;
        if (aSum < 2) continue;

        const invA = 1 / aSum;
        const r = (src[i11] * a11 * w11 + src[i21] * a21 * w21 + src[i12] * a12 * w12 + src[i22] * a22 * w22) * invA;
        const g = (src[i11 + 1] * a11 * w11 + src[i21 + 1] * a21 * w21 + src[i12 + 1] * a12 * w12 + src[i22 + 1] * a22 * w22) * invA;
        const b = (src[i11 + 2] * a11 * w11 + src[i21 + 2] * a21 * w21 + src[i12 + 2] * a12 * w12 + src[i22 + 2] * a22 * w22) * invA;
        this.blendPixel(px, py, r, g, b, aSum * (1 / 255));
      }
    }
  }

  measureText(text: string, fontSize: number, letterSpacing = 0): number {
    const scale = fontSize / FONT_SIZE;
    let w = 0;
    const chars = [...text];
    for (let i = 0; i < chars.length; i++) {
      if (chars[i] === "·" || chars[i] === "•") {
        w += 14 * scale;
      } else {
        const g = FONT_GLYPHS[resolveGlyphChar(chars[i])] ?? FONT_GLYPHS[" "];
        w += g[0] * scale;
      }
      if (i < chars.length - 1) w += letterSpacing;
    }
    return w;
  }

  drawText(
    atlas: Uint8Array,
    text: string,
    x: number,
    cy: number,
    fontSize: number,
    maxWidth: number,
    color: Rgb,
    opts?: { align?: "center" | "left"; letterSpacing?: number; shadow?: boolean; alpha?: number },
  ): void {
    const clean = text.trim();
    if (!clean) return;
    const align = opts?.align ?? "center";
    const spacing = opts?.letterSpacing ?? 0;
    const alphaMul = opts?.alpha ?? 1;

    let size = fontSize;
    let totalW = this.measureText(clean, size, spacing);
    if (totalW > maxWidth && totalW > 0) {
      size = size * (maxWidth / totalW);
      totalW = maxWidth;
    }
    const scale = size / FONT_SIZE;
    const startX = align === "center" ? x - totalW / 2 : x;
    const topY = cy - (FONT_LINE_HEIGHT * scale) / 2;

    const renderPass = (ox: number, oy: number, col: Rgb, passAlpha: number) => {
      let curX = startX + ox;
      const inv255 = passAlpha / 255;
      for (const rawCh of clean) {
        if (rawCh === "·" || rawCh === "•") {
          const dotW = 14 * scale;
          const dotR = Math.max(1.3, 3.2 * scale);
          this.fillCircleGlow(curX + dotW / 2, cy + oy, dotR * 1.4, col, passAlpha * 0.95);
          this.fillRoundedRect(
            curX + dotW / 2 - dotR * 0.7,
            cy + oy - dotR * 0.7,
            dotR * 1.4,
            dotR * 1.4,
            dotR * 0.7,
            col,
            passAlpha,
          );
          curX += dotW + spacing;
          continue;
        }
        const ch = resolveGlyphChar(rawCh);
        const g = FONT_GLYPHS[ch] ?? FONT_GLYPHS[" "];
        const [adv, gxOff, gyOff, gw, gh, byteOff] = g;
        if (gw > 0 && gh > 0) {
          const dw = Math.max(1, Math.round(gw * scale));
          const dh = Math.max(1, Math.round(gh * scale));
          const px0 = Math.round(curX + gxOff * scale);
          const py0 = Math.round(topY + gyOff * scale + oy);
          const invDw = gw / dw;
          const invDh = gh / dh;

          for (let dy = 0; dy < dh; dy++) {
            const py = py0 + dy;
            if (py < 0 || py >= this.height) continue;
            const sy = (dy + 0.5) * invDh - 0.5;
            const y1 = sy < 0 ? 0 : sy >= gh - 1 ? gh - 1 : sy | 0;
            const y2 = y1 + 1 < gh ? y1 + 1 : y1;
            const fy = sy > y1 ? sy - y1 : 0;
            const r1 = byteOff + y1 * gw;
            const r2 = byteOff + y2 * gw;

            for (let dx = 0; dx < dw; dx++) {
              const px = px0 + dx;
              if (px < 0 || px >= this.width) continue;
              const sx = (dx + 0.5) * invDw - 0.5;
              const x1 = sx < 0 ? 0 : sx >= gw - 1 ? gw - 1 : sx | 0;
              const x2 = x1 + 1 < gw ? x1 + 1 : x1;
              const fx = sx > x1 ? sx - x1 : 0;

              const a =
                atlas[r1 + x1] * (1 - fx) * (1 - fy) +
                atlas[r1 + x2] * fx * (1 - fy) +
                atlas[r2 + x1] * (1 - fx) * fy +
                atlas[r2 + x2] * fx * fy;
              if (a > 6) {
                this.blendPixel(px, py, col.r, col.g, col.b, a * inv255);
              }
            }
          }
        }
        curX += adv * scale + spacing;
      }
    };

    if (opts?.shadow) {
      renderPass(0, 2, { r: 0, g: 0, b: 0 }, 0.6 * alphaMul);
    }
    renderPass(0, 0, color, alphaMul);
  }
}

function wrapLines(text: string, maxChars: number, maxLines: number): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let cur = "";
  for (const w of words) {
    const candidate = cur ? `${cur} ${w}` : w;
    if (candidate.length <= maxChars) {
      cur = candidate;
    } else {
      if (cur) lines.push(cur);
      cur = w.length > maxChars ? w.slice(0, maxChars - 1) + "." : w;
      if (lines.length >= maxLines) break;
    }
  }
  if (cur && lines.length < maxLines) lines.push(cur);
  return lines.slice(0, maxLines);
}

function drawFallbackCrest(
  canvas: RgbCanvas,
  atlas: Uint8Array,
  cx: number,
  cy: number,
  size: number,
  monogram: string,
  accent: Rgb,
): void {
  const r = size / 2;
  canvas.fillCircleGlow(cx, cy, r * 1.25, accent, 0.28);
  canvas.fillRoundedRect(
    cx - r * 0.85,
    cy - r * 0.85,
    r * 1.7,
    r * 1.7,
    r * 0.4,
    { r: 12, g: 18, b: 32 },
    0.94,
    accent,
    0.85,
    2,
  );
  canvas.drawText(atlas, monogram.toUpperCase().slice(0, 3), cx, cy + 2, size * 0.36, size * 1.15, { r: 255, g: 255, b: 255 }, {
    letterSpacing: 1.2,
    shadow: true,
  });
}

function drawCrestOrMonogram(
  canvas: RgbCanvas,
  atlas: Uint8Array,
  img: RgbaImage | null,
  monogram: string,
  cx: number,
  cy: number,
  size: number,
  glowColor: Rgb,
): void {
  if (img) {
    // Tight dark cinema contact shadow + subtle club-color halo so crests pop off stadium plates
    canvas.fillCircleGlow(cx, cy + 4, size * 0.62, { r: 2, g: 4, b: 8 }, 0.60);
    canvas.fillCircleGlow(cx, cy, size * 0.72, glowColor, 0.24);
    canvas.fillCircleGlow(cx, cy, size * 0.44, { r: 245, g: 248, b: 255 }, 0.12);
    canvas.drawImageFit(img, cx, cy, size, size);
  } else {
    drawFallbackCrest(canvas, atlas, cx, cy, size, monogram, glowColor);
  }
}

export interface PosterPngInput {
  theme: PosterTheme;
  badge: string;
  topLine: string;
  bottomLine?: string;
  date?: string;
  pill?: string;
  footer?: string;
  monogram1?: string;
  monogram2?: string;
  clubColor1?: string;
  clubColor2?: string;
  crest1?: RgbaImage | null;
  crest2?: RgbaImage | null;
  leagueLogo?: RgbaImage | null;
  backdropPlate?: RgbaImage | null;
}

export async function renderPosterPng(input: PosterPngInput): Promise<Uint8Array> {
  const atlas = await getFontAtlas();
  const pal = THEMES[input.theme] ?? THEMES.other;
  const c1 = parseOptionalHex(input.clubColor1) ?? pal.accent1;
  const c2 = parseOptionalHex(input.clubColor2) ?? pal.accent2;

  const W = 320;
  const H = 480;
  const canvas = new RgbCanvas(W, H);

  if (input.backdropPlate) {
    canvas.fillCinemaPlate(
      input.backdropPlate,
      "poster",
      { x: W * 0.22, y: H * 0.28, r: 215, color: c1, strength: 0.25 },
      { x: W * 0.80, y: H * 0.48, r: 215, color: c2, strength: 0.22 },
    );
  } else {
    canvas.fillOledDualGlow(
      pal.bgTop,
      pal.bgBot,
      { x: W * 0.24, y: H * 0.30, r: 235, color: c1, strength: 0.36 },
      { x: W * 0.78, y: H * 0.56, r: 235, color: c2, strength: 0.32 },
    );
    if (input.theme === "f1" || input.theme === "motogp") {
      canvas.drawDiagonalStripe(232, 36, 120, pal.accent1, 0.11);
      canvas.drawDiagonalStripe(280, 18, 120, pal.accent2, 0.07);
    } else {
      canvas.strokeCircle(W / 2, H * 0.43, 96, 1.4, pal.accent1, 0.15);
      canvas.fillRect(22, H * 0.43, W - 44, 1, pal.accent1, 0.13);
    }
  }

  canvas.drawThinFrame(10, pal.accent1, input.backdropPlate ? 0.22 : 0.25);
  canvas.fillTopBar(4, c1, c2);

  // Top competition badge + official league crest (always optically centered!)
  const badgeLabel = input.badge.toUpperCase().slice(0, 22);
  const badgeTextW = canvas.measureText(badgeLabel, 11.5, 1.1);
  const logoSlot = input.leagueLogo ? 24 : 0;
  const contentW = Math.min(248, badgeTextW + logoSlot);
  const pillW = Math.max(96, Math.min(276, Math.round(contentW + 30)));
  const pillX = Math.round((W - pillW) / 2);
  canvas.fillRoundedRect(pillX, 26, pillW, 28, 14, pal.pillBg, 0.90, pal.accent1, 0.75, 1.2);

  if (input.leagueLogo) {
    const groupStart = Math.round(W / 2 - contentW / 2);
    canvas.fillCircleGlow(groupStart + 9, 40, 12, { r: 255, g: 255, b: 255 }, 0.14);
    canvas.drawImageFit(input.leagueLogo, groupStart + 9, 40, 18, 18);
    canvas.drawText(atlas, badgeLabel, groupStart + 24, 41, 11.5, pillW - 40, pal.pillText, {
      align: "left",
      letterSpacing: 1.1,
    });
  } else {
    canvas.drawText(atlas, badgeLabel, W / 2, 41, 11.5, pillW - 20, pal.pillText, { letterSpacing: 1.1 });
  }

  if (input.bottomLine) {
    const crestY = 148;
    drawCrestOrMonogram(canvas, atlas, input.crest1 ?? null, input.monogram1 ?? "H", 90, crestY, 102, c1);
    drawCrestOrMonogram(canvas, atlas, input.crest2 ?? null, input.monogram2 ?? "A", 230, crestY, 102, c2);

    canvas.fillRoundedRect(142, crestY - 16, 36, 32, 16, { r: 10, g: 13, b: 22 }, 0.95, pal.accent1, 0.85, 1.3);
    canvas.drawText(atlas, "VS", 160, crestY + 1, 13, 28, { r: 255, g: 255, b: 255 }, { letterSpacing: 1 });

    const topLines = wrapLines(input.topLine.toUpperCase(), 15, 2);
    const botLines = wrapLines(input.bottomLine.toUpperCase(), 15, 2);
    let yCur = topLines.length === 1 ? 250 : 240;
    for (const ln of topLines) {
      canvas.drawText(atlas, ln, W / 2, yCur, 24, 276, { r: 255, g: 255, b: 255 }, { letterSpacing: 0.6, shadow: true });
      yCur += 27;
    }

    canvas.fillRect(88, yCur - 3, 52, 1.3, c1, 0.65);
    canvas.drawText(atlas, "VS", W / 2, yCur - 2, 11.5, 32, pal.pillText, { letterSpacing: 1.6 });
    canvas.fillRect(180, yCur - 3, 52, 1.3, c2, 0.65);

    yCur += 23;
    for (const ln of botLines) {
      canvas.drawText(atlas, ln, W / 2, yCur, 24, 276, { r: 255, g: 255, b: 255 }, { letterSpacing: 0.6, shadow: true });
      yCur += 27;
    }
  } else {
    const centerImg = input.crest1 ?? input.leagueLogo ?? null;
    if (centerImg) {
      drawCrestOrMonogram(canvas, atlas, centerImg, input.monogram1 ?? "PRO", W / 2, 150, 124, c1);
    } else if (input.monogram1) {
      drawFallbackCrest(canvas, atlas, W / 2, 150, 118, input.monogram1, c1);
    }

    const titleLines = wrapLines(input.topLine.toUpperCase(), 18, 3);
    const titleSize = titleLines.length >= 3 ? 21 : titleLines.length === 2 ? 25 : 28;
    const lineStep = titleLines.length >= 3 ? 26 : 32;
    const startY = centerImg || input.monogram1 ? (titleLines.length === 1 ? 270 : titleLines.length === 2 ? 254 : 244) : 212;
    titleLines.forEach((ln, idx) => {
      canvas.drawText(atlas, ln, W / 2, startY + idx * lineStep, titleSize, 278, { r: 255, g: 255, b: 255 }, {
        letterSpacing: 0.7,
        shadow: true,
      });
    });

    if (input.pill) {
      const pTxt = input.pill.toUpperCase().slice(0, 18);
      const pw = Math.max(106, Math.min(220, Math.round(canvas.measureText(pTxt, 13, 1.4) + 34)));
      canvas.fillRoundedRect(Math.round((W - pw) / 2), 350, pw, 29, 14.5, c1, 0.94, { r: 255, g: 255, b: 255 }, 0.25, 1);
      canvas.drawText(atlas, pTxt, W / 2, 365, 13, pw - 20, contrastTextOnBg(c1), { letterSpacing: 1.4 });
    }
  }

  if (input.date) {
    canvas.drawText(atlas, input.date.toUpperCase().slice(0, 20), W / 2, 404, 13, 240, { r: 203, g: 213, b: 225 }, {
      letterSpacing: 1.8,
    });
  }
  const footer = (input.footer ?? "OPENSPORTS · FULL REPLAY").toUpperCase().slice(0, 28);
  canvas.fillRoundedRect(42, 424, W - 84, 28, 14, { r: 12, g: 18, b: 30 }, 0.90, pal.accent1, 0.35, 1.1);
  canvas.drawText(atlas, footer, W / 2, 439, 10.5, W - 104, { r: 196, g: 210, b: 228 }, { letterSpacing: 1.4 });

  return encodePngRgb(W, H, canvas.buf);
}

export async function renderHeroBannerPng(input: PosterPngInput): Promise<Uint8Array> {
  const atlas = await getFontAtlas();
  const pal = THEMES[input.theme] ?? THEMES.other;
  const c1 = parseOptionalHex(input.clubColor1) ?? pal.accent1;
  const c2 = parseOptionalHex(input.clubColor2) ?? pal.accent2;

  const W = 512;
  const H = 288;
  const canvas = new RgbCanvas(W, H);

  if (input.backdropPlate) {
    canvas.fillCinemaPlate(
      input.backdropPlate,
      "banner",
      { x: W * 0.34, y: H * 0.36, r: 240, color: c1, strength: 0.24 },
      { x: W * 0.78, y: H * 0.36, r: 240, color: c2, strength: 0.24 },
    );
  } else {
    canvas.fillOledDualGlow(
      pal.bgTop,
      pal.bgBot,
      { x: W * 0.32, y: H * 0.35, r: 275, color: c1, strength: 0.40 },
      { x: W * 0.78, y: H * 0.35, r: 275, color: c2, strength: 0.38 },
    );
    if (input.theme === "f1" || input.theme === "motogp") {
      canvas.drawDiagonalStripe(375, 56, 136, pal.accent1, 0.14);
      canvas.drawDiagonalStripe(448, 26, 136, pal.accent2, 0.08);
    } else {
      canvas.strokeCircle(W * 0.58, H * 0.44, 104, 1.5, pal.accent1, 0.16);
      canvas.fillRect(W * 0.58, 18, 1.3, H - 36, pal.accent1, 0.12);
    }
  }

  canvas.fillTopBar(4, c1, c2);

  const badgeLabel = input.badge.toUpperCase().slice(0, 22);
  const badgeTextW = canvas.measureText(badgeLabel, 11, 1.2);
  const logoSlot = input.leagueLogo ? 22 : 0;
  const contentW = Math.min(220, badgeTextW + logoSlot);
  const pillW = Math.max(92, Math.min(250, Math.round(contentW + 26)));
  const pillX = W - pillW - 22;
  canvas.fillRoundedRect(pillX, 18, pillW, 28, 14, pal.pillBg, 0.88, pal.accent1, 0.72, 1.1);
  if (input.leagueLogo) {
    const groupStart = Math.round(pillX + pillW / 2 - contentW / 2);
    canvas.drawImageFit(input.leagueLogo, groupStart + 9, 32, 18, 18);
    canvas.drawText(atlas, badgeLabel, groupStart + 22, 33, 11, pillW - 34, pal.pillText, { align: "left", letterSpacing: 1.2 });
  } else {
    canvas.drawText(atlas, badgeLabel, pillX + pillW / 2, 33, 11, pillW - 18, pal.pillText, { letterSpacing: 1.2 });
  }

  if (input.bottomLine) {
    const cy = 126;
    drawCrestOrMonogram(canvas, atlas, input.crest1 ?? null, input.monogram1 ?? "H", 202, cy, 110, c1);
    drawCrestOrMonogram(canvas, atlas, input.crest2 ?? null, input.monogram2 ?? "A", 398, cy, 110, c2);

    canvas.fillRoundedRect(280, cy - 18, 40, 36, 18, { r: 10, g: 13, b: 22 }, 0.94, pal.accent1, 0.85, 1.3);
    canvas.drawText(atlas, "VS", 300, cy + 1, 14, 32, { r: 255, g: 255, b: 255 }, { letterSpacing: 1.2 });
  } else {
    const centerImg = input.crest1 ?? input.leagueLogo ?? null;
    if (centerImg) {
      drawCrestOrMonogram(canvas, atlas, centerImg, input.monogram1 ?? "PRO", 352, 134, 134, c1);
    } else if (input.monogram1) {
      drawFallbackCrest(canvas, atlas, 352, 134, 124, input.monogram1, c1);
    }
  }

  canvas.drawBottomVignette(0.55, 0.72);
  if (input.date) {
    const dt = input.date.toUpperCase().slice(0, 20);
    const dw = Math.min(canvas.measureText(dt, 11.5, 1.4), 180);
    canvas.drawText(atlas, dt, W - 22 - dw / 2, H - 22, 11.5, 180, { r: 203, g: 213, b: 225 }, {
      letterSpacing: 1.4,
    });
  }

  return encodePngRgb(W, H, canvas.buf);
}

export interface HubCoverSpec {
  theme: PosterTheme;
  title: string;
  subtitle: string;
  badge: string;
  logo?: RgbaImage | null;
  backdropPlate?: RgbaImage | null;
}

export async function renderHubCoverPng(spec: HubCoverSpec): Promise<Uint8Array> {
  const atlas = await getFontAtlas();
  const pal = THEMES[spec.theme] ?? THEMES.other;

  const W = 512;
  const H = 288;
  const canvas = new RgbCanvas(W, H);

  if (spec.backdropPlate) {
    canvas.fillCinemaPlate(
      spec.backdropPlate,
      "hub",
      { x: W * 0.18, y: H * 0.46, r: 230, color: pal.accent1, strength: 0.20 },
      { x: W * 0.84, y: H * 0.48, r: 220, color: pal.accent2, strength: 0.16 },
    );
  } else {
    canvas.fillOledDualGlow(
      pal.bgTop,
      pal.bgBot,
      { x: W * 0.22, y: H * 0.45, r: 275, color: pal.accent1, strength: 0.44 },
      { x: W * 0.82, y: H * 0.50, r: 245, color: pal.accent2, strength: 0.32 },
    );
    if (spec.theme === "f1" || spec.theme === "motogp") {
      canvas.drawDiagonalStripe(352, 60, 140, pal.accent1, 0.16);
      canvas.drawDiagonalStripe(432, 28, 140, pal.accent2, 0.09);
    } else {
      canvas.strokeCircle(W * 0.78, H * 0.50, 102, 1.6, pal.accent1, 0.18);
      canvas.strokeCircle(W * 0.78, H * 0.50, 70, 1.2, pal.accent2, 0.12);
    }
  }

  canvas.drawThinFrame(10, pal.accent1, spec.backdropPlate ? 0.26 : 0.34);
  canvas.fillTopBar(4, pal.accent1, pal.accent2);

  const bTxt = spec.badge.toUpperCase();
  const bw = Math.max(102, Math.min(230, Math.round(canvas.measureText(bTxt, 11, 1.3) + 28)));
  canvas.fillRoundedRect(32, 34, bw, 26, 13, pal.pillBg, 0.92, pal.accent1, 0.75, 1.1);
  canvas.drawText(atlas, bTxt, 32 + bw / 2, 48, 11, bw - 16, pal.pillText, { letterSpacing: 1.3 });

  const titleLines = wrapLines(spec.title.toUpperCase(), 15, 2);
  let yCur = titleLines.length === 1 ? 134 : 116;
  const maxTextW = spec.logo ? 290 : 435;
  for (const ln of titleLines) {
    canvas.drawText(atlas, ln, 34, yCur, 37, maxTextW, { r: 255, g: 255, b: 255 }, {
      align: "left",
      letterSpacing: 1.0,
      shadow: true,
    });
    yCur += 42;
  }

  canvas.drawText(atlas, spec.subtitle.toUpperCase(), 34, 212, 13, maxTextW, { r: 203, g: 213, b: 225 }, {
    align: "left",
    letterSpacing: 1.4,
  });

  canvas.fillRoundedRect(34, 236, 170, 24, 12, { r: 12, g: 18, b: 30 }, 0.92, pal.accent1, 0.45, 1.1);
  canvas.drawText(atlas, "OPENSPORTS · SPORTS HUB", 119, 249, 9.5, 154, { r: 210, g: 222, b: 238 }, { letterSpacing: 1.1 });

  if (spec.logo) {
    canvas.fillCircleGlow(402, 144, 86, { r: 2, g: 4, b: 8 }, 0.62);
    canvas.fillCircleGlow(402, 144, 92, pal.accent1, 0.26);
    canvas.fillCircleGlow(402, 144, 56, { r: 255, g: 255, b: 255 }, 0.14);
    canvas.drawImageFit(spec.logo, 402, 144, 136, 136);
  }

  return encodePngRgb(W, H, canvas.buf);
}

const plateCache = new Map<string, RgbaImage | null>();

export function themeToPlateKey(theme: PosterTheme, hubKey?: string): string {
  if (hubKey === "sports_hero") return "sports_hero";
  switch (theme) {
    case "pl":
      return "pl";
    case "ucl":
      return "ucl";
    case "laliga":
    case "seriea":
    case "bundesliga":
    case "ligue1":
    case "cup":
    case "football":
    case "club":
      return "football";
    case "ufc":
      return "ufc";
    case "boxing":
      return "boxing";
    case "f1":
      return "f1";
    case "motogp":
      return "motogp";
    case "nba":
      return "nba";
    case "nfl":
      return "nfl";
    case "nhl":
      return "nhl";
    case "tennis":
      return "tennis";
    case "other":
    default:
      return "sports_hero";
  }
}

export async function loadBackdropPlate(
  assets: Fetcher | undefined,
  orientation: "p" | "l",
  plateKey: string,
): Promise<RgbaImage | null> {
  if (!assets) return null;
  const cacheKey = `${orientation}_${plateKey}`;
  if (plateCache.has(cacheKey)) return plateCache.get(cacheKey) ?? null;
  try {
    const res = await assets.fetch(new Request(`https://assets.local/plates/${cacheKey}.png`));
    if (!res.ok) {
      plateCache.set(cacheKey, null);
      return null;
    }
    const decoded = await decodePng(new Uint8Array(await res.arrayBuffer()));
    plateCache.set(cacheKey, decoded);
    return decoded;
  } catch {
    return null;
  }
}

const espnImgMem = new Map<string, RgbaImage>();

export async function fetchDecodedEspnPng(
  url: string,
  cacheTag: string,
  ctx: ExecutionContext,
): Promise<RgbaImage | null> {
  const memHit = espnImgMem.get(cacheTag);
  if (memHit) return memHit;

  const cache = caches.default;
  const cacheReq = new Request(`https://cache.opensports.internal/espn-img-v1/${encodeURIComponent(cacheTag)}`);
  const cached = await cache.match(cacheReq);
  if (cached) {
    try {
      const buf = new Uint8Array(await cached.arrayBuffer());
      const decoded = await decodePng(buf);
      if (decoded) {
        if (espnImgMem.size > 260) espnImgMem.clear();
        espnImgMem.set(cacheTag, decoded);
      }
      return decoded;
    } catch {
      // fall through
    }
  }

  try {
    const res = await fetch(url, {
      headers: { "User-Agent": "OpenSports/0.2" },
      redirect: "manual",
      signal: AbortSignal.timeout(4500),
    });
    if (!res.ok) return null;
    const cl = Number(res.headers.get("content-length") || "0");
    if (cl > 1_500_000) return null;
    const arr = new Uint8Array(await res.arrayBuffer());
    if (arr.byteLength > 1_500_000) return null;
    const decoded = await decodePng(arr);
    if (!decoded) return null;

    if (espnImgMem.size > 260) espnImgMem.clear();
    espnImgMem.set(cacheTag, decoded);
    ctx.waitUntil(
      cache.put(
        cacheReq,
        new Response(arr, {
          headers: {
            "Content-Type": "image/png",
            "Cache-Control": "public, max-age=604800",
          },
        }),
      ),
    );
    return decoded;
  } catch {
    return null;
  }
}
