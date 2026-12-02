// Cutest Kitten Picture Showdown — "First Butterfly"
// A tiny ginger kitten peeking out of a knitted basket on a sunny
// windowsill, one paw stretched up toward a butterfly.
// Drawn entirely in code: a hand-rolled raster canvas + PNG encoder.
// Node 22, stdlib only (node:fs, node:path, node:zlib). No network,
// no clock reads, no Math.random — fully deterministic output.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { deflateSync } from "node:zlib";

const W = 1024;
const H = 1024;
const OUT = "/output/entry.png";

// ---------- deterministic pseudo-random (fixed seed, no Math.random) ----------
let seed = 20261203;
function rnd(): number {
  seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

// ---------- colour helpers ----------
type RGB = [number, number, number];
function rgb(r: number, g: number, b: number): RGB { return [r, g, b]; }
function mix(a: RGB, b: RGB, t: number): RGB {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}
function shade(c: RGB, f: number): RGB {
  return f < 1 ? mix(c, [0, 0, 0], 1 - f) : mix(c, [255, 255, 255], f - 1);
}

// ---------- canvas ----------
const buf = new Uint8ClampedArray(W * H * 3);
function setPx(x: number, y: number, c: RGB, a = 1): void {
  const ix = Math.round(x), iy = Math.round(y);
  if (ix < 0 || iy < 0 || ix >= W || iy >= H) return;
  const o = (iy * W + ix) * 3;
  if (a >= 1) { buf[o] = c[0]; buf[o + 1] = c[1]; buf[o + 2] = c[2]; }
  else {
    buf[o] = buf[o] + (c[0] - buf[o]) * a;
    buf[o + 1] = buf[o + 1] + (c[1] - buf[o + 1]) * a;
    buf[o + 2] = buf[o + 2] + (c[2] - buf[o + 2]) * a;
  }
}
function fillRect(x0: number, y0: number, x1: number, y1: number, c: RGB): void {
  for (let y = Math.max(0, Math.floor(y0)); y < Math.min(H, Math.ceil(y1)); y++)
    for (let x = Math.max(0, Math.floor(x0)); x < Math.min(W, Math.ceil(x1)); x++)
      setPx(x, y, c);
}
function ellipse(cx: number, cy: number, rx: number, ry: number, c: RGB, a = 1): void {
  const x0 = Math.max(0, Math.floor(cx - rx)), x1 = Math.min(W - 1, Math.ceil(cx + rx));
  const y0 = Math.max(0, Math.floor(cy - ry)), y1 = Math.min(H - 1, Math.ceil(cy + ry));
  for (let y = y0; y <= y1; y++) {
    const dy = (y - cy) / ry;
    const dx = Math.sqrt(Math.max(0, 1 - dy * dy));
    const xl = Math.ceil(cx - rx * dx), xr = Math.floor(cx + rx * dx);
    for (let x = xl; x <= xr; x++) setPx(x, y, c, a);
  }
}
function circle(cx: number, cy: number, r: number, c: RGB, a = 1): void {
  ellipse(cx, cy, r, r, c, a);
}
// soft radial glow: colour fading to transparent
function glow(cx: number, cy: number, r: number, c: RGB, strength: number): void {
  const x0 = Math.max(0, Math.floor(cx - r)), x1 = Math.min(W - 1, Math.ceil(cx + r));
  const y0 = Math.max(0, Math.floor(cy - r)), y1 = Math.min(H - 1, Math.ceil(cy + r));
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const d = Math.hypot(x - cx, y - cy) / r;
    if (d >= 1) continue;
    const t = (1 - d) * (1 - d);
    setPx(x, y, c, strength * t);
  }
}
function poly(pts: [number, number][], c: RGB, a = 1): void {
  let minY = Infinity, maxY = -Infinity;
  for (const p of pts) { minY = Math.min(minY, p[1]); maxY = Math.max(maxY, p[1]); }
  for (let y = Math.max(0, Math.floor(minY)); y <= Math.min(H - 1, Math.ceil(maxY)); y++) {
    const xs: number[] = [];
    for (let i = 0; i < pts.length; i++) {
      const [x1, y1] = pts[i], [x2, y2] = pts[(i + 1) % pts.length];
      if ((y1 <= y && y2 > y) || (y2 <= y && y1 > y)) {
        xs.push(x1 + ((y - y1) / (y2 - y1)) * (x2 - x1));
      }
    }
    xs.sort((p, q) => p - q);
    for (let i = 0; i + 1 < xs.length; i += 2)
      for (let x = Math.max(0, Math.ceil(xs[i])); x <= Math.min(W - 1, Math.floor(xs[i + 1])); x++)
        setPx(x, y, c, a);
  }
}
// thick line drawn as a chain of circles
function thickLine(x0: number, y0: number, x1: number, y1: number, w: number, c: RGB, a = 1): void {
  const len = Math.hypot(x1 - x0, y1 - y0);
  const n = Math.max(1, Math.ceil(len / (w * 0.4)));
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    circle(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, w / 2, c, a);
  }
}
// quadratic bezier stroke
function curve(x0: number, y0: number, cx: number, cy: number, x1: number, y1: number, w: number, c: RGB, a = 1): void {
  const n = 40;
  let px = x0, py = y0;
  for (let i = 1; i <= n; i++) {
    const t = i / n, u = 1 - t;
    const x = u * u * x0 + 2 * u * t * cx + t * t * x1;
    const y = u * u * y0 + 2 * u * t * cy + t * t * y1;
    thickLine(px, py, x, y, w, c, a);
    px = x; py = y;
  }
}

// ---------- PNG encoder (hand-rolled, zlib deflate) ----------
function crc32(data: Buffer): number {
  let table = (crc32 as unknown as { t?: Int32Array }).t;
  if (!table) {
    table = new Int32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      table[n] = c;
    }
    (crc32 as unknown as { t: Int32Array }).t = table;
  }
  let crc = 0xffffffff;
  for (let i = 0; i < data.length; i++) crc = table[(crc ^ data[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}
function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function encodePNG(): Buffer {
  const raw = Buffer.alloc(H * (1 + W * 3));
  for (let y = 0; y < H; y++) {
    raw[y * (1 + W * 3)] = 0; // filter none
    Buffer.from(buf.buffer, y * W * 3, W * 3).copy(raw, y * (1 + W * 3) + 1);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4);
  ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

// ---------- palette ----------
const CREAM = rgb(253, 244, 226);
const WALL = rgb(250, 232, 205);
const WALL_D = rgb(240, 214, 178);
const SUN = rgb(255, 214, 140);
const WOOD = rgb(196, 148, 96);
const WOOD_D = rgb(160, 114, 68);
const BASKET = rgb(198, 152, 92);
const BASKET_D = rgb(150, 104, 54);
const BLANKET = rgb(255, 246, 232);
const FUR = rgb(232, 152, 74);      // ginger
const FUR_L = rgb(248, 190, 110);   // light ginger
const FUR_D = rgb(196, 108, 42);    // dark ginger stripe
const FUR_CREAM = rgb(252, 236, 210);
const PINK = rgb(244, 150, 158);
const PINK_D = rgb(226, 110, 122);
const EYE = rgb(214, 128, 34);      // amber
const EYE_D = rgb(120, 66, 12);
const DARK = rgb(52, 32, 22);
const YARN = rgb(238, 120, 110);

// ---------- scene: warm wall, window light, sunbeam, sill ----------
function drawBackground(): void {
  // vertical warm gradient wall
  for (let y = 0; y < H; y++) {
    const t = y / H;
    const c = mix(WALL, WALL_D, t * 0.7);
    for (let x = 0; x < W; x++) setPx(x, y, c);
  }
  // big soft sun glow from upper left (the window)
  glow(240, 170, 560, SUN, 0.55);
  glow(240, 170, 300, rgb(255, 240, 200), 0.5);
  // diagonal sunbeam across the wall
  poly([[60, 0], [330, 0], [760, 1024], [430, 1024]], rgb(255, 226, 160), 0.16);
  poly([[380, 0], [520, 0], [950, 1024], [790, 1024]], rgb(255, 226, 160), 0.10);
  // (no hard window frame — just the soft glow of the window light)
  // floating dust motes in the light
  for (let i = 0; i < 46; i++) {
    const x = 60 + rnd() * 560, y = 60 + rnd() * 700;
    circle(x, y, 1.5 + rnd() * 2.5, rgb(255, 244, 210), 0.35 + rnd() * 0.35);
  }
  // wooden windowsill the basket sits on
  fillRect(0, 880, W, 144, WOOD);
  for (let y = 880; y < 1024; y++) {
    const t = (y - 880) / 144;
    for (let x = 0; x < W; x++) setPx(x, y, mix(WOOD, WOOD_D, t * 0.55));
  }
  thickLine(0, 880, W, 880, 6, WOOD_D, 0.8);
  // wood grain
  for (let i = 0; i < 9; i++) {
    const y = 905 + rnd() * 100;
    curve(0, y, 300, y + (rnd() - 0.5) * 14, W, y + (rnd() - 0.5) * 10, 2, WOOD_D, 0.25);
  }
}

// ---------- basket, blanket, yarn, butterfly ----------
// Wicker basket: wide ellipse body with weave bands, rim, blanket draped over it.
function drawBasket(): void {
  // body (trapezoid-ish rounded): bottom ellipse + side walls
  poly([[300, 700], [724, 700], [700, 900], [324, 900]], BASKET);
  ellipse(512, 700, 212, 66, BASKET_D);
  ellipse(512, 700, 212, 66, BASKET);
  // weave: horizontal bands
  for (let i = 0; i < 5; i++) {
    const y = 726 + i * 34;
    const half = 200 - i * 8;
    thickLine(512 - half, y, 512 + half, y, 10, BASKET_D, 0.55);
    // vertical weave ticks
    for (let x = 330; x <= 694; x += 34) {
      const t = (x - 512) / 220;
      const yy = y + 8 * (1 - t * t);
      thickLine(x, yy - 8, x, yy + 8, 6, BASKET_D, 0.35);
    }
  }
  // rim
  ellipse(512, 700, 224, 72, BASKET_D);
  ellipse(512, 700, 212, 64, BASKET);
  ellipse(512, 700, 196, 56, rgb(120, 78, 38)); // dark opening
  // knitted blanket draped over the rim, left and right
  poly([[300, 668], [420, 652], [436, 742], [330, 760], [296, 700]], BLANKET);
  poly([[724, 668], [604, 652], [588, 742], [694, 760], [728, 700]], BLANKET);
  // knit texture: little v-stitches
  for (let i = 0; i < 26; i++) {
    const x = 316 + rnd() * 104, y = 664 + rnd() * 80;
    thickLine(x, y, x + 5, y + 6, 2, rgb(228, 200, 160), 0.7);
    thickLine(x + 10, y, x + 5, y + 6, 2, rgb(228, 200, 160), 0.7);
  }
  for (let i = 0; i < 26; i++) {
    const x = 604 + rnd() * 104, y = 664 + rnd() * 80;
    thickLine(x, y, x + 5, y + 6, 2, rgb(228, 200, 160), 0.7);
    thickLine(x + 10, y, x + 5, y + 6, 2, rgb(228, 200, 160), 0.7);
  }
  // soft shadow under basket
  ellipse(512, 906, 250, 26, rgb(90, 58, 30), 0.28);
}

// Yarn ball with loose strand, on the sill to the right.
function drawYarn(): void {
  circle(838, 838, 62, YARN);
  // wrap arcs
  for (let i = 0; i < 9; i++) {
    const a0 = rnd() * Math.PI * 2;
    const r = 20 + rnd() * 38;
    curve(838 + Math.cos(a0) * r, 838 + Math.sin(a0) * r,
      838 + Math.cos(a0 + 1.2) * (r + 8), 838 + Math.sin(a0 + 1.2) * (r + 8),
      838 + Math.cos(a0 + 2.4) * r, 838 + Math.sin(a0 + 2.4) * r,
      5, shade(YARN, 0.82), 0.8);
  }
  // loose strand curling toward the basket
  curve(800, 872, 760, 906, 700, 884, 4, YARN, 0.9);
  curve(700, 884, 660, 868, 640, 900, 4, YARN, 0.9);
  glow(838, 838, 70, rgb(255, 190, 180), 0.18);
}

// Butterfly the kitten is reaching for.
function drawButterfly(cx: number, cy: number, s: number): void {
  const wing = rgb(255, 176, 66);
  const wing2 = rgb(255, 120, 90);
  // upper wings
  poly([[cx, cy], [cx - 52 * s, cy - 44 * s], [cx - 34 * s, cy + 6 * s]], wing);
  poly([[cx, cy], [cx + 52 * s, cy - 44 * s], [cx + 34 * s, cy + 6 * s]], wing);
  // lower wings
  poly([[cx, cy], [cx - 38 * s, cy + 8 * s], [cx - 12 * s, cy + 34 * s]], wing2);
  poly([[cx, cy], [cx + 38 * s, cy + 8 * s], [cx + 12 * s, cy + 34 * s]], wing2);
  // wing spots
  circle(cx - 34 * s, cy - 22 * s, 7 * s, rgb(255, 246, 220), 0.9);
  circle(cx + 34 * s, cy - 22 * s, 7 * s, rgb(255, 246, 220), 0.9);
  circle(cx - 20 * s, cy + 18 * s, 5 * s, rgb(255, 246, 220), 0.85);
  circle(cx + 20 * s, cy + 18 * s, 5 * s, rgb(255, 246, 220), 0.85);
  // body + antennae
  thickLine(cx, cy - 16 * s, cx, cy + 22 * s, 7 * s, DARK, 1);
  curve(cx - 2 * s, cy - 16 * s, cx - 14 * s, cy - 34 * s, cx - 22 * s, cy - 38 * s, 2.5, DARK, 1);
  curve(cx + 2 * s, cy - 16 * s, cx + 14 * s, cy - 34 * s, cx + 22 * s, cy - 38 * s, 2.5, DARK, 1);
  glow(cx, cy, 70 * s, rgb(255, 220, 140), 0.22);
}

// ---------- the kitten ----------
// Fur edge strokes around a circle, for a soft fluffy outline.
function furEdge(cx: number, cy: number, r: number, a0: number, a1: number, c: RGB): void {
  for (let a = a0; a <= a1; a += 0.07) {
    const x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r;
    const len = 5 + rnd() * 7;
    thickLine(x, y, x + Math.cos(a) * len, y + Math.sin(a) * len, 4, c, 0.55);
  }
}
function drawEar(cx: number, cy: number, tilt: number): void {
  // outer ear: wide triangle, tip softly rounded by the head overlap
  const tipX = cx + tilt * 34, tipY = cy - 96;
  poly([[cx - 66, cy + 44], [tipX, tipY], [cx + 66, cy + 40]], FUR);
  // inner ear
  const ix = cx + tilt * 22, iy = cy - 26;
  poly([[cx - 38, cy + 16], [ix, cy - 66], [cx + 40, cy + 14]], PINK);
  // inner-ear fur tufts
  for (let i = 0; i < 7; i++) {
    const x = cx - 26 + rnd() * 52, y = cy - 60 + rnd() * 46;
    thickLine(x, y, x + (rnd() - 0.5) * 8, y + 10 + rnd() * 8, 3, FUR_L, 0.8);
  }
}
function drawEye(cx: number, cy: number): void {
  // gaze lifted up-right, toward the butterfly
  const gx = 5, gy = -7;
  // eye white / amber iris / pupil / highlights — big and glossy
  ellipse(cx, cy, 46, 54, rgb(255, 250, 238));            // eye shape
  ellipse(cx + gx, cy + gy + 2, 40, 48, EYE);             // amber iris
  ellipse(cx + gx, cy + gy + 2, 30, 38, shade(EYE, 1.15)); // lighter inner iris
  ellipse(cx + gx, cy + gy + 2, 17, 26, EYE_D);           // pupil
  circle(cx + gx - 13, cy + gy - 18, 11, rgb(255, 255, 255), 0.95); // main glint
  circle(cx + gx + 12, cy + gy + 16, 5, rgb(255, 255, 255), 0.7);   // small glint
  // upper lash line
  curve(cx - 44, cy - 26, cx, cy - 58, cx + 44, cy - 26, 5, DARK, 0.85);
  // happy lower lid crease
  curve(cx - 34, cy + 40, cx, cy + 52, cx + 34, cy + 40, 3, FUR_D, 0.5);
}
function drawKitten(): void {
  const HX = 512, HY = 500; // head centre
  // ears (behind head)
  drawEar(386, 400, -0.5);
  drawEar(638, 400, 0.5);
  // head
  ellipse(HX, HY, 196, 176, FUR);
  // warm light from upper left on the head
  glow(HX - 90, HY - 90, 190, rgb(255, 226, 160), 0.28);
  // cheek fluff
  ellipse(HX, HY + 84, 150, 84, FUR_L, 0.85);
  // forehead stripes — short, tapered, following the head curve
  for (let i = -2; i <= 2; i++) {
    const x = HX + i * 36;
    poly([[x - 8, HY - 164], [x + 8, HY - 164], [x + 5, HY - 116], [x - 5, HY - 116]], FUR_D);
  }
  // cheek stripes
  poly([[HX - 190, HY + 6], [HX - 150, HY + 14], [HX - 156, HY + 30], [HX - 192, HY + 24]], FUR_D);
  poly([[HX + 190, HY + 6], [HX + 150, HY + 14], [HX + 156, HY + 30], [HX + 192, HY + 24]], FUR_D);
  // muzzle (cream)
  ellipse(HX, HY + 92, 96, 62, FUR_CREAM);
  // eyes — big, amber, looking up at the butterfly
  drawEye(HX - 82, HY - 34);
  drawEye(HX + 82, HY - 34);
  // nose
  poly([[HX - 26, HY + 52], [HX + 26, HY + 52], [HX, HY + 80]], PINK);
  circle(HX, HY + 56, 8, PINK_D, 0.5);
  // mouth: tiny open smile
  curve(HX, HY + 80, HX - 8, HY + 104, HX - 34, HY + 100, 4, DARK, 0.9);
  curve(HX, HY + 80, HX + 8, HY + 104, HX + 34, HY + 100, 4, DARK, 0.9);
  ellipse(HX, HY + 106, 12, 8, PINK_D, 0.85); // little tongue hint
  // whiskers
  for (const s of [-1, 1]) {
    thickLine(HX + s * 88, HY + 66, HX + s * 218, HY + 40, 2.5, rgb(255, 250, 240), 0.85);
    thickLine(HX + s * 88, HY + 84, HX + s * 214, HY + 84, 2.5, rgb(255, 250, 240), 0.85);
    thickLine(HX + s * 88, HY + 102, HX + s * 208, HY + 128, 2.5, rgb(255, 250, 240), 0.85);
  }
  // fluffy edge around the head — right side, chin and left side only (top stays clean)
  furEdge(HX, HY, 188, -0.35 * Math.PI, 1.35 * Math.PI, FUR_L);
  // two little front paws resting on the basket rim
  ellipse(HX - 88, HY + 196, 36, 24, FUR);
  ellipse(HX + 88, HY + 196, 36, 24, FUR);
  for (const px of [HX - 88, HX + 88]) {
    thickLine(px - 12, HY + 180, px - 12, HY + 204, 2, FUR_D, 0.6);
    thickLine(px + 2, HY + 178, px + 2, HY + 204, 2, FUR_D, 0.6);
    thickLine(px + 14, HY + 180, px + 14, HY + 202, 2, FUR_D, 0.6);
  }
  // fur strokes on the forehead and cheeks
  for (let i = 0; i < 60; i++) {
    const a = rnd() * Math.PI * 2;
    const r = 60 + rnd() * 110;
    const x = HX + Math.cos(a) * r * 1.05, y = HY + Math.sin(a) * r * 0.9;
    if (y > HY + 130 || y < HY - 120) continue;
    thickLine(x, y, x + Math.cos(a) * 8, y + Math.sin(a) * 8, 2, FUR_D, 0.28);
  }
}
// Reaching paw: stretched up from the basket's right side toward the butterfly.
function drawPaw(): void {
  // arm from shoulder (right of head) up-right, paw stopping just short of the butterfly
  thickLine(640, 620, 700, 470, 62, FUR, 1);
  thickLine(700, 470, 742, 340, 52, FUR, 1);
  // paw pad at the top, slightly cupped, toes tucked
  ellipse(748, 312, 44, 38, FUR);
  ellipse(748, 312, 44, 38, FUR_L, 0.35);
  // three small toe bumps on the top edge
  circle(724, 282, 11, FUR);
  circle(746, 274, 11, FUR);
  circle(768, 282, 11, FUR);
  // toe beans (pink, peeking)
  circle(746, 274, 4, PINK, 0.9);
  circle(768, 282, 4, PINK, 0.9);
  // fur strokes along the arm
  for (let i = 0; i < 22; i++) {
    const t = rnd();
    const x = 640 + (742 - 640) * t + (rnd() - 0.5) * 30;
    const y = 620 + (340 - 620) * t + (rnd() - 0.5) * 30;
    thickLine(x, y, x + 8, y - 6, 2, FUR_D, 0.3);
  }
}

// ---------- compose + write ----------
function main(): void {
  drawBackground();
  drawBasket();
  drawYarn();
  drawButterfly(806, 208, 1.0);
  drawKitten();
  drawPaw();
  // soft warm vignette to finish the picture
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const dx = (x - 512) / 512, dy = (y - 512) / 512;
    const d = Math.sqrt(dx * dx + dy * dy);
    if (d > 0.82) setPx(x, y, rgb(120, 70, 30), (d - 0.82) * 0.55);
  }
  mkdirSync("/output", { recursive: true });
  const png = encodePNG();
  writeFileSync(OUT, png);
  console.log(`wrote ${OUT}: ${png.length} bytes`);
}

main();
